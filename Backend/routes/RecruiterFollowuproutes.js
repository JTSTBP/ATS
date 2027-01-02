const express = require("express");
const mongoose = require("mongoose");
const Job = require("../models/Jobs");
const User = require("../models/Users");
const SourcedCandidate = require("../models/SourcedCandidate");
const CandidateByJob = require("../models/CandidatesByJob");
const CallLog = require("../models/CallLog");
const FollowUp = require("../models/FollowUp");
const Communication = require("../models/Communication");
const CommunicationTemplate = require("../models/CommunicationTemplate");
const ActivityLog = require("../models/activitylog");
const upload = require("../middleware/upload");
const { protect } = require("../middleware/authMiddleware");
const logActivity = require("./logactivity");
const { formatEmailErrorResponse } = require("../services/emailService");
const { sendUserMail } = require("../services/userEmailService");
const { sendWhatsAppMessage } = require("../services/whatsappService");
const { scheduleForStep } = require("../services/emailSequenceWorker");
const { getLineupForm, validateLineupFields } = require("../services/lineupConversion");
const { getSignedUrl } = require("../config/s3Config");
const { validateCandidateContact } = require('../services/candidateContact');

const router = express.Router();
const { reportDateRange, buildReportRows } = require('../services/followUpReport');
const { getEmailSequences, selectEmailSequence } = require('../services/emailSequences');
const { suppressEmail, normalizeEmail } = require('../services/emailSuppression');
const EmailSuppression = require('../models/EmailSuppression');
const EmailEnrollment = require('../models/EmailEnrollment');

const EMAIL_CATEGORIES = [
  "No Answer",
  "Call Back",
  "Job Opportunity",
  "JD Sharing",
  "Interested Candidate",
  "Interview Reminder",
  "Interview Follow-up",
  "Offer Follow-up",
  "Joining Reminder",
  "Custom",
];

const WHATSAPP_CATEGORIES = [
  "No Answer",
  "Job Opportunity",
  "JD Sharing",
  "Call Back",
  "Interview Reminder",
  "Follow-up",
  "Joining Reminder",
  "Custom",
];

const requireRecruiter = async (req, res, next) => {
  if (!req.user || req.user.isDisabled) {
    return res.status(401).json({ success: false, message: "Unauthorized" });
  }
  if (!["Recruiter", "Admin", "Manager", "Mentor"].includes(req.user.designation)) {
    return res.status(403).json({ success: false, message: "Not allowed" });
  }
  try {
    if (req.user.designation === "Mentor") {
      // Keep the requirement scope in sync with Jobroutes: a mentor can see
      // requirements assigned to any direct or secondary reportee.
      const reportees = await User.find({
        $or: [{ reporter: req.user._id }, { secondary_managers: req.user._id }],
      }).select("_id").lean();
      const leads = req.user.teamId ? await User.distinct("_id",{teamId:req.user.teamId,designation:"Mentor"}) : [req.user._id];
      const teamIds = [...leads, ...reportees.map((member) => member._id)];
      req.followUpTeamIds = teamIds;
      req.followUpRequirementIds = await Job.find({
        $or: [
          { CreatedBy: { $in: leads } },
          { assignedMentors: { $in: leads } },
          { assignedRecruiters: { $in: teamIds } },
        ],
      }).distinct("_id");
    }
    next();
  } catch (error) {
    console.error("Follow-up access setup failed:", error);
    res.status(500).json({ success: false, message: "Unable to load follow-up access" });
  }
};

router.use(protect, requireRecruiter);
const teamEmailOnly = (_req, res) => res.status(403).json({
  message: 'Email sequences are now started by a mentor or manager from Team email sequences. Recruiters can continue adding contacts and connecting their mailbox.',
});

const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const toId = (value) => String(value?._id || value || "");
const isObjectId = (value) => mongoose.Types.ObjectId.isValid(String(value || ""));
const canSeeAllFollowUps = (user) => ["Admin", "Manager"].includes(user?.designation);
const ownerScope = (req) => {
  if (canSeeAllFollowUps(req.user)) return {};
  if (req.user?.designation === "Mentor") return {
    requirementId: { $in: req.followUpRequirementIds || [] },
    recruiterId: { $in: req.followUpTeamIds || [req.user._id] },
  };
  return { recruiterId: req.user._id };
};
const candidateJobScope = (req, requirementId) => ({
  requirementId,
  ...(req.user?.designation === "Mentor"
    ? { recruiterId: { $in: req.followUpTeamIds || [req.user._id] } }
    : req.user?.designation === "Recruiter"
      ? { recruiterId: req.user._id }
      : {}),
});
const scopedQuery = (...conditions) => {
  const valid = conditions.filter((condition) => condition && Object.keys(condition).length > 0);
  return valid.length <= 1 ? (valid[0] || {}) : { $and: valid };
};

const getCandidateField = (candidate, keys) => {
  for (const key of keys) {
    if (candidate?.[key] !== undefined && candidate?.[key] !== null && String(candidate[key]).trim() !== "") {
      return String(candidate[key]).trim();
    }
  }
  const fields = candidate?.dynamicFields || {};
  for (const key of keys) {
    if (fields[key] !== undefined && fields[key] !== null && String(fields[key]).trim() !== "") {
      return String(fields[key]).trim();
    }
  }
  return "";
};

const formatLocation = (location) => {
  if (!location) return "";
  if (Array.isArray(location)) return location.map((item) => item?.name || item).filter(Boolean).join(", ");
  if (typeof location === "object") return location.name || "";
  return String(location);
};

const formatSalary = (salary) => {
  if (!salary) return "";
  const min = salary.min || "";
  const max = salary.max || "";
  const currency = salary.currency || "";
  return [currency, [min, max].filter(Boolean).join(" - ")].filter(Boolean).join(" ");
};

const formatExperience = (experience) => {
  if (!experience) return "";
  const range = [experience.min, experience.max].filter(Boolean).join(" - ");
  return range ? `${range} ${experience.unit || "years"}` : "";
};

const recruiterJobQuery = (user, followUpRequirementIds = []) => {
  if (user.designation === "Admin" || user.designation === "Manager") return {};
  if (user.designation === "Mentor") return { _id: { $in: followUpRequirementIds } };
  return {
    $or: [
      { assignedRecruiters: user._id },
      { leadRecruiter: user._id },
    ],
  };
};

const assertJobAccess = async (req, jobId) => {
  if (!isObjectId(jobId)) return null;
  const job = await Job.findOne({ _id: jobId, ...recruiterJobQuery(req.user, req.followUpRequirementIds) })
    .populate("clientId", "companyName name clientName")
    .lean();
  return job;
};

const assertCandidateAccess = async (req, candidateId) => {
  if (!isObjectId(candidateId)) return { candidate: null, job: null };
  const candidateQuery = req.user.designation === "Mentor"
    ? { _id: candidateId, recruiterId: { $in: req.followUpTeamIds || [req.user._id] } }
    : req.user.designation === "Recruiter"
      ? { _id: candidateId, recruiterId: req.user._id }
      : { _id: candidateId };
  const candidate = await SourcedCandidate.findOne(candidateQuery)
    .populate({
      path: "requirementId",
      populate: { path: "clientId", select: "companyName name clientName" },
    })
    .populate("recruiterId", "name email designation")
    .lean();
  if (!candidate || !candidate.requirementId) return { candidate: null, job: null };
  const job = await assertJobAccess(req, candidate.requirementId._id || candidate.requirementId);
  if (!job) return { candidate: null, job: null };
  return { candidate, job };
};

const buildCandidateSummary = (candidate, extras = {}) => ({
  _id: candidate._id,
  requirementId: candidate.requirementId?._id || candidate.requirementId || candidate.jobId?._id || candidate.jobId || null,
  name: getCandidateField(candidate, ["name", "candidateName", "CandidateName", "Name"]) || "Unnamed Candidate",
  email: getCandidateField(candidate, ["Email", "email"]),
  phone: getCandidateField(candidate, ["phoneNumber", "Phone", "phone", "Mobile", "mobile"]),
  experience: getCandidateField(candidate, ["Experience", "experience", "totalExperience"]),
  currentCompany: getCandidateField(candidate, ["Current Company", "currentCompany", "company"]),
  resumeUrl: getSignedUrl(candidate.resumeFileUrl || candidate.resumeUrl),
  designation: candidate.designation,
  location: candidate.location,
  screening:candidate.screening||[], pipelineTags:candidate.pipelineTags||[],
  recruiterNotes: candidate.recruiterNotes,
  ...(candidate.contactSource === 'Shine' && {
    preferredLocation: candidate.preferredLocation, currentSalary: candidate.currentSalary,
    expectedSalary: candidate.expectedSalary, noticePeriod: candidate.noticePeriod,
    education: typeof candidate.education === 'string' ? candidate.education : '',
    skills: Array.isArray(candidate.skills) ? candidate.skills.filter(skill => typeof skill === 'string') : []
  }),
  linkedinStage: candidate.linkedinStage,
  linkedinSnoozedUntil: candidate.linkedinSnoozedUntil,
  linkedinProfile: candidate.linkedinProfile || '',
  contactSource: candidate.contactSource || null,
  consent:candidate.consent||"Unknown",
  status: candidate.status || "Sourced",
  createdAt: candidate.createdAt,
  recruiterId: candidate.recruiterId?._id || candidate.recruiterId,
  addedBy: candidate.recruiterId ? {
    _id: candidate.recruiterId._id || candidate.recruiterId,
    name: candidate.recruiterId.name || "Unknown User",
    email: candidate.recruiterId.email || "",
    designation: candidate.recruiterId.designation || "",
  } : null,
  isDuplicate: candidate.isDuplicate || false,
  originalCandidateId: candidate.originalCandidateId || null,
  ...extras,
});

const buildPhoneRegex = (phoneStr) => {
  if (!phoneStr) return null;
  const digits = String(phoneStr).replace(/\D/g, "");
  if (digits.length >= 10) {
    return new RegExp(`${digits.slice(-10).split("").join("\\D*")}\\D*$`);
  }
  return new RegExp(escapeRegex(String(phoneStr).trim()), "i");
};

const buildCandidateMatchConditions = (email, phone) => {
  const or = [];
  const cleanEmail = String(email || "").trim();
  if (cleanEmail) {
    or.push({ email: new RegExp(`^${escapeRegex(cleanEmail)}$`, "i") });
  }
  const phoneRegex = buildPhoneRegex(phone);
  if (phoneRegex) {
    or.push({ phoneNumber: phoneRegex });
  }
  return or;
};

const getCandidateAdditionBlock = async (req, job, email, phone, checkOwnSource = true, excludeCandidateId = null) => {
  const jobId = job._id;
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanPhone = String(phone || "").replace(/\D/g, "");
  if (!cleanEmail && !cleanPhone) return { canAdd: true };
  const phoneKey = value => {
    const digits = String(value || "").replace(/\D/g, "");
    return digits.length >= 10 ? digits.slice(-10) : digits;
  };
  // Normal candidate fields are configurable: labels, casing and field IDs vary by job.
  const definitions = new Map();
  (job.candidateFields || []).forEach(field => {
    const name = String(field.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const kind = field.type === "email" || name.includes("email") ? "email"
      : field.type === "tel" || /phone|mobile|contactnumber/.test(name) ? "phone" : "";
    if (kind) {
      definitions.set(field.name, kind);
      if (field.id) definitions.set(field.id, kind);
    }
  });
  const normalCandidates = await CandidateByJob.find({ jobId }).select("dynamicFields").lean();
  const isNormalDuplicate = normalCandidates.some(candidate => Object.entries(candidate.dynamicFields || {}).some(([key, value]) => {
    const name = key.toLowerCase().replace(/[^a-z0-9]/g, "");
    const kind = definitions.get(key) || (name.includes("email") ? "email" : /phone|mobile|contactnumber/.test(name) ? "phone" : "");
    const values = Array.isArray(value) ? value : [value];
    return values.some(item => kind === "email" ? Boolean(cleanEmail) && String(item ?? "").trim().toLowerCase() === cleanEmail
      : kind === "phone" && Boolean(cleanPhone) && phoneKey(item) === phoneKey(cleanPhone));
  }));
  if (isNormalDuplicate) {
    return { canAdd: false, duplicateSource: "normal", message: "Duplicate: this profile already exists in this requirement's candidates list and cannot be added again." };
  }
  const sourceMatches = buildCandidateMatchConditions(email, phone);
  if (checkOwnSource && req.user.designation === "Recruiter" && sourceMatches.length && await SourcedCandidate.exists({ requirementId: jobId, recruiterId: req.user._id, ...(excludeCandidateId ? { _id: { $ne: excludeCandidateId } } : {}), $or: sourceMatches })) {
    return { canAdd: false, duplicateSource: "own_source", message: "You have already added this profile to this requirement." };
  }
  return { canAdd: true };
};

const normalizeWhatsAppPhone = (value = "") => {
  const raw = String(value || "").trim();
  if (!raw) return "";
  let digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) digits = `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) digits = `91${digits.slice(1)}`;
  return digits;
};

const buildWhatsAppUrl = (phone, body = "") => {
  const normalizedPhone = normalizeWhatsAppPhone(phone);
  if (!normalizedPhone) return "";
  return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(String(body || ""))}`;
};

const buildJobSummary = (job, counts = {}) => ({
  _id: job._id,
  title: job.title,
  company: job.clientId?.companyName || job.clientId?.clientName || job.clientId?.name || "N/A",
  location: formatLocation(job.location),
  experience: formatExperience(job.experience),
  salary: formatSalary(job.salary),
  employmentType: job.employmentType,
  keySkills: job.keySkills || [],
  noOfPositions: job.noOfPositions || 0,
  status: job.status,
  candidateCount: counts.candidateCount ?? job.candidateCount ?? 0,
  pendingFollowUpsCount: counts.pendingFollowUpsCount || 0,
  createdAt: job.createdAt,
});

const templateVariables = (candidate, job, recruiter, extras = {}) => ({
  candidateName: getCandidateField(candidate, ["name", "candidateName", "CandidateName", "Name"]) || "Candidate",
  jobTitle: job?.title || "the role",
  companyName: job?.clientId?.companyName || job?.clientId?.clientName || job?.clientId?.name || "our client",
  location: formatLocation(job?.location) || "the mentioned location",
  recruiterName: recruiter?.name || "Recruitment Team",
  experience: getCandidateField(candidate, ["Experience", "experience", "totalExperience"]),
  salary: formatSalary(job?.salary),
  interviewDate: extras.interviewDate || "",
  joiningDate: extras.joiningDate || "",
});

const renderTemplate = (text, variables) => String(text || "").replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => {
  const profileNameKeys = ["candidateName", "profileName", "name"];
  return profileNameKeys.includes(key) ? variables.candidateName || "Candidate" : variables[key] || "";
});

const escapeHtml = (value = "") => String(value)
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#039;");

const getPublicBaseUrl = () => {
  const configured = process.env.PUBLIC_BASE_URL || process.env.BACKEND_PUBLIC_URL || process.env.APP_URL || process.env.FRONTEND_URL || "";
  return String(configured).replace(/\/$/, "");
};

const getCompanyLogoUrl = () => {
  const explicitLogo = process.env.COMPANY_LOGO_URL || process.env.EMAIL_LOGO_URL || "";
  if (explicitLogo) return explicitLogo;
  const baseUrl = getPublicBaseUrl();
  return baseUrl ? `${baseUrl}/uploads/logos/logo-1772087065032-examle.jpg` : "";
};

const toPlainText = (paragraphs) => paragraphs.filter(Boolean).join("\n\n");

const buildEmailHtml = ({ subject, eyebrow, paragraphs, ctaText, signatureName, vars }) => {
  const logoUrl = getCompanyLogoUrl();
  const safeSubject = escapeHtml(subject);
  const safeEyebrow = escapeHtml(eyebrow || "Recruitment Follow-up");
  const details = [
    ["Role", vars.jobTitle],
    ["Company", vars.companyName],
    ["Location", vars.location],
    ["Experience", vars.experience],
    ["Compensation", vars.salary],
  ].filter(([, value]) => value);

  return `
    <div style="margin:0;padding:0;background:#f4f7fb;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;background:#f4f7fb;padding:24px 0;">
        <tr>
          <td align="center" style="padding:24px 12px;">
            <table role="presentation" width="640" cellspacing="0" cellpadding="0" style="width:100%;max-width:640px;border-collapse:collapse;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 18px 40px rgba(15,23,42,0.08);">
              <tr>
                <td style="background:linear-gradient(135deg,#0f172a 0%,#1d4ed8 58%,#0f766e 100%);padding:26px 30px;color:#ffffff;">
                  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
                    <tr>
                      <td style="vertical-align:middle;">
                        ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="Jobs Territory" width="148" style="display:block;max-width:148px;height:auto;background:#ffffff;border-radius:10px;padding:8px;" />` : `<div style="font-size:22px;font-weight:800;letter-spacing:.3px;">Jobs Territory</div>`}
                      </td>
                      <td align="right" style="vertical-align:middle;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#dbeafe;">
                        ${safeEyebrow}
                      </td>
                    </tr>
                  </table>
                  <h1 style="margin:26px 0 0;font-size:28px;line-height:1.2;font-weight:800;color:#ffffff;">${safeSubject}</h1>
                </td>
              </tr>
              <tr>
                <td style="padding:30px;">
                  ${paragraphs.map((paragraph) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#334155;">${escapeHtml(paragraph).replace(/\n/g, "<br/>")}</p>`).join("")}
                  ${details.length ? `
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:22px 0;background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
                      ${details.map(([label, value]) => `
                        <tr>
                          <td style="width:34%;padding:12px 16px;border-bottom:1px solid #e2e8f0;font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:#64748b;">${escapeHtml(label)}</td>
                          <td style="padding:12px 16px;border-bottom:1px solid #e2e8f0;font-size:14px;font-weight:700;color:#0f172a;">${escapeHtml(value)}</td>
                        </tr>
                      `).join("")}
                    </table>
                  ` : ""}
                  ${ctaText ? `<div style="margin:24px 0;"><span style="display:inline-block;background:#2563eb;color:#ffffff;border-radius:10px;padding:12px 18px;font-size:14px;font-weight:800;">${escapeHtml(ctaText)}</span></div>` : ""}
                  <p style="margin:24px 0 0;font-size:15px;line-height:1.7;color:#334155;">Regards,<br/><strong>${escapeHtml(signatureName)}</strong><br/><span style="color:#64748b;">Jobs Territory Recruitment Team</span></p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </div>
  `;
};

const makeEmailTemplate = ({ label, subject, eyebrow, paragraphs, ctaText, vars }) => ({
  label,
  subject,
  body: toPlainText([...paragraphs, `Regards,\n${vars.recruiterName}\nJobs Territory Recruitment Team`]),
  htmlBody: buildEmailHtml({ subject, eyebrow, paragraphs, ctaText, signatureName: vars.recruiterName, vars }),
});

const makeGeneratedTemplates = (channel, category, candidate, job, recruiter) => {
  const vars = templateVariables(candidate, job, recruiter);
  const baseSubject = `${vars.jobTitle} opportunity - ${vars.companyName}`;
  if (channel === "EMAIL") {
    const noAnswer = category === "No Answer";
    const callback = category === "Call Back";
    return [
      makeEmailTemplate({
        label: "Professional Branded",
        subject: noAnswer ? `Following up on the ${vars.jobTitle} opportunity` : baseSubject,
        eyebrow: "Opportunity Follow-up",
        ctaText: "Reply with your availability",
        vars,
        paragraphs: [
          `Hi ${vars.candidateName},`,
          noAnswer
            ? `I tried reaching you regarding the ${vars.jobTitle} opportunity with ${vars.companyName}. I wanted to share the key details and understand whether this role aligns with your current career plans.`
            : `We are working on a ${vars.jobTitle} opportunity with ${vars.companyName}, and your profile looks relevant for the requirement.`,
          `Please share a convenient time for a brief discussion. I will walk you through the role, expectations, location, compensation details and next steps.`,
        ],
      }),
      makeEmailTemplate({
        label: "Executive Summary",
        subject: `Role details for ${vars.jobTitle} - ${vars.companyName}`,
        eyebrow: "Role Snapshot",
        ctaText: "Confirm interest",
        vars,
        paragraphs: [
          `Hello ${vars.candidateName},`,
          `Sharing a concise overview of the ${vars.jobTitle} opening with ${vars.companyName}. Based on the available information, this could be a strong fit for your background.`,
          callback
            ? `As discussed, please confirm a suitable time to reconnect so we can take this forward without delay.`
            : `If you are open to exploring this opportunity, please reply with your updated availability and any key expectations we should keep in mind.`,
        ],
      }),
      makeEmailTemplate({
        label: "Warm Follow-up",
        subject: `Can we connect about ${vars.jobTitle}?`,
        eyebrow: "Candidate Connect",
        ctaText: "Schedule a quick call",
        vars,
        paragraphs: [
          `Hi ${vars.candidateName},`,
          `Hope you are doing well. I am reaching out from Jobs Territory about a ${vars.jobTitle} opening with ${vars.companyName}.`,
          `I would be happy to share the complete job description and answer any questions you may have. Please let me know when you would be comfortable speaking for a few minutes.`,
        ],
      }),
    ];
  }

  return [
    {
      label: "Short",
      body: `Hi ${vars.candidateName}, we tried reaching you regarding the ${vars.jobTitle} opportunity. Please let us know a convenient time to connect.`,
    },
    {
      label: "Detailed",
      body: `Hi ${vars.candidateName}, this is ${vars.recruiterName} from Jobs Territory. We have a ${vars.jobTitle} opening with ${vars.companyName} in ${vars.location}. Please reply if you are interested.`,
    },
    {
      label: "Reminder",
      body: `Hello ${vars.candidateName}, gentle reminder about the ${vars.jobTitle} opportunity. Please share your availability for a quick discussion.`,
    },
  ];
};

const makeDraftStudioTemplates = (candidate, job, recruiter) => {
  const vars = templateVariables(candidate, job, recruiter);
  const steps = [
    {
      label: "Email 1 - Introduction",
      subject: `${vars.jobTitle} opportunity with ${vars.companyName}`,
      eyebrow: "Opportunity Introduction",
      ctaText: "Reply with availability",
      paragraphs: [
        `Hi ${vars.candidateName},`,
        `I am reaching out from Jobs Territory about a ${vars.jobTitle} opportunity with ${vars.companyName}. Your profile appears relevant for the requirement, and I wanted to check whether you are open to exploring a new role.`,
        `Please reply with a suitable time for a short conversation so I can share the role details, expectations and next steps.`,
      ],
    },
    {
      label: "Email 2 - Role Context",
      subject: `More context on the ${vars.jobTitle} role`,
      eyebrow: "Role Context",
      ctaText: "Share your interest",
      paragraphs: [
        `Hi ${vars.candidateName},`,
        `Following up with a little more context on the ${vars.jobTitle} opening. The role is connected to ${vars.companyName}${vars.location ? ` in ${vars.location}` : ""}, and we are aligning candidates based on experience, skills and availability.`,
        `If this sounds relevant, please share your current availability and any expectations you would like us to keep in mind.`,
      ],
    },
    {
      label: "Email 3 - Recruiter Support",
      subject: `Can I help with details for ${vars.jobTitle}?`,
      eyebrow: "Recruiter Support",
      ctaText: "Ask a question",
      paragraphs: [
        `Hello ${vars.candidateName},`,
        `I wanted to make it easy for you to evaluate the ${vars.jobTitle} opportunity. I can walk you through the job description, interview process, compensation range and work location before you decide.`,
        `Please let me know what information would help you assess the opportunity better.`,
      ],
    },
    {
      label: "Email 4 - Availability Check",
      subject: `Checking your availability for a quick discussion`,
      eyebrow: "Availability Check",
      ctaText: "Confirm a time",
      paragraphs: [
        `Hi ${vars.candidateName},`,
        `Just checking whether you had a chance to review my earlier notes about the ${vars.jobTitle} role with ${vars.companyName}.`,
        `If you are interested, please send a convenient time today or tomorrow. If not, a short reply is completely fine and I will update our records accordingly.`,
      ],
    },
    {
      label: "Email 5 - Close the Loop",
      subject: `Should I close this for now?`,
      eyebrow: "Closing Follow-up",
      ctaText: "Reply if interested",
      paragraphs: [
        `Hi ${vars.candidateName},`,
        `I have not been able to connect with you regarding the ${vars.jobTitle} opportunity, so I will close the loop for now.`,
        `If you would like to revisit this role or hear about similar opportunities later, please reply and I will be happy to help.`,
      ],
    },
  ];
  return steps.map((step, index) => ({
    ...makeEmailTemplate({ ...step, vars }),
    step: index,
  }));
};

const sendEmailCommunication = async ({ communication, recruiter, recipient, subject, body, htmlBody }) => {
  const result = await sendUserMail(recruiter._id, {
    to: recipient,
    subject,
    html: htmlBody || body.replace(/\n/g, "<br/>"),
    text: body,
  });
  communication.status = "sent";
  communication.providerMessageId = result.messageId || result.traceId;
  communication.sentAt = new Date();
  communication.errorMessage = undefined;
  await communication.save();
  return communication;
};

const getCandidateCommunicationSnapshot = async (candidateIds, scope = {}) => {
  const [calls, communications, followUps] = await Promise.all([
    CallLog.find({ candidateId: { $in: candidateIds }, ...scope }).sort({ createdAt: -1 }).lean(),
    Communication.find({ candidateId: { $in: candidateIds }, ...scope }).sort({ createdAt: -1 }).lean(),
    FollowUp.find({ candidateId: { $in: candidateIds }, ...scope }).sort({ dueDate: 1, dueTime: 1 }).lean(),
  ]);

  const byCandidate = new Map();
  candidateIds.forEach((id) => byCandidate.set(String(id), {}));
  calls.forEach((call) => {
    const bucket = byCandidate.get(String(call.candidateId));
    if (bucket && !bucket.lastCall) bucket.lastCall = call;
  });
  communications.forEach((communication) => {
    const bucket = byCandidate.get(String(communication.candidateId));
    if (bucket && !bucket.lastCommunication) bucket.lastCommunication = communication;
    if (bucket && communication.channel === 'EMAIL' && communication.replyDetectedAt && (!bucket.emailRespondedAt || new Date(communication.replyDetectedAt) > new Date(bucket.emailRespondedAt))) bucket.emailRespondedAt = communication.replyDetectedAt;
  });
  displayDueStatus(followUps).forEach((followUp) => {
    const bucket = byCandidate.get(String(followUp.candidateId));
    if (!bucket) return;
    if (["Pending", "Overdue"].includes(followUp.status) && !bucket.nextFollowUp) bucket.nextFollowUp = followUp;
    const previous = bucket.latestFollowUp;
    const changedAt = item => new Date(item.updatedAt || item.createdAt || item.dueDate).getTime();
    if (!previous || changedAt(followUp) > changedAt(previous)) bucket.latestFollowUp = followUp;
  });
  return byCandidate;
};


async function sourcingTeam(user) {
  if (user.designation === 'Admin') return null;
  if (user.designation === 'Recruiter') return [user._id];
  const reports = ids => User.find({ $or: [{ reporter: { $in: ids } }, { secondary_managers: { $in: ids } }] }).select('_id designation').lean();
  const members = await reports([user._id]);
  if (user.designation === 'Manager') {
    const leads = members.filter(m => m.designation === 'Mentor').map(m => m._id);
    if (leads.length) members.push(...await reports(leads));
  }
  return members.map(m => m._id);
}

async function allocatedRecruiters(user, job) {
  const team = await sourcingTeam(user);
  const allowed = team && new Set(team.map(toId));
  const ids = (job.assignedRecruiters || []).filter(id => !allowed || allowed.has(toId(id)));
  return User.find({ _id: { $in: ids }, designation: 'Recruiter', isDisabled: { $ne: true } })
    .select('name email').sort({ name: 1 }).lean();
}

router.get('/requirements/:requirementId/recruiters', async (req, res, next) => {
  try {
    const job = await assertJobAccess(req, req.params.requirementId);
    if (!job) return res.sendStatus(404);
    res.json(await allocatedRecruiters(req.user, job));
  } catch (error) { next(error); }
});

const linkedInScope = async (req, acrossJobs = false) => {
  const team = req.followUpTeamIds || await sourcingTeam(req.user);
  return {
    contactSource: 'LinkedIn',
    ...(team && { recruiterId: { $in: [...team, req.user._id].map(id => new mongoose.Types.ObjectId(toId(id))) } }),
    ...(req.user.designation === 'Mentor' && { requirementId: { $in: req.followUpRequirementIds } }),
    ...(acrossJobs && req.user.designation === 'Recruiter' && { requirementId: { $in: await Job.distinct('_id', recruiterJobQuery(req.user)) } }),
  };
};

const pendingLinkedIn = async (req, acrossJobs = false) => ({
  ...await linkedInScope(req, acrossJobs),
  status: { $nin: ['Lineup', 'Not interested', 'Wrong number'] },
  linkedinStage: { $nin: ['completed', 'saved'] },
  $and: [{ $or: [{ linkedinSnoozedUntil: null }, { linkedinSnoozedUntil: { $lte: new Date() } }] }],
});

const confirmedRequests = async req => ({
  ...await linkedInScope(req, true),
  linkedinSentAt: { $type: 'date' },
});

// Older records only store the first follow-up timestamp and the final action.
// Replied and not_interested also close a record, but do not imply a send.
const firstFollowUp = { $ne: [{ $ifNull: ['$linkedinFollowedUpAt', null] }, null] };
const finalFollowUp = { $or: [
  { $ne: [{ $ifNull: ['$linkedinFinalFollowUpAt', null] }, null] },
  { $eq: ['$linkedinOutcome', 'completed'] },
] };
const hasFollowUp = { $or: [firstFollowUp, finalFollowUp] };
const hasMessage = { $or: [
  { $ne: [{ $ifNull: ['$linkedinMessagedAt', null] }, null] },
  { $eq: ['$linkedinStage', 'messaged'] }, hasFollowUp,
] };
const countIf = expression => ({ $sum: { $cond: [expression, 1, 0] } });

router.get('/linkedin/acceptance/candidates', async (req, res, next) => {
  try {
    const { owner, metric, page = '1' } = req.query;
    if (typeof owner !== 'string' || (owner !== 'all' && !isObjectId(owner)) ||
        !['sent', 'accepted', 'pending', 'messaged', 'followups'].includes(metric) ||
        typeof page !== 'string' || !/^[1-9]\d{0,6}$/.test(page)) return res.sendStatus(400);
    const filter = owner === 'all' ? {} : { recruiterId: owner };
    if (metric === 'messaged') filter.$expr = hasMessage;
    if (metric === 'followups') filter.$expr = hasFollowUp;
    if (metric === 'accepted') filter.linkedinAcceptedAt = { $ne: null };
    if (metric === 'pending') filter.linkedinAcceptedAt = null;
    const rows = await SourcedCandidate.find(scopedQuery(await confirmedRequests(req), filter))
      .select('name linkedinProfile linkedinSentAt linkedinAcceptedAt requirementId linkedinStage linkedinOutcome linkedinMessagedAt linkedinFollowedUpAt linkedinFinalFollowUpAt')
      .sort({ linkedinSentAt: -1, _id: -1 }).skip((Number(page) - 1) * 20).limit(21)
      .populate({ path: 'requirementId', model: Job, select: 'title' }).lean();
    res.json({ rows: rows.slice(0, 20), hasMore: rows.length > 20 });
  } catch (error) { next(error); }
});

router.get('/linkedin/acceptance', async (req, res, next) => {
  try {
    const rows = await SourcedCandidate.aggregate([
      { $match: await confirmedRequests(req) },
      { $group: { _id: '$recruiterId', sent: { $sum: 1 },
        messaged: countIf(hasMessage), firstFollowUps: countIf(firstFollowUp), finalFollowUps: countIf(finalFollowUp),
        accepted: { $sum: { $cond: [{ $ifNull: ['$linkedinAcceptedAt', false] }, 1, 0] } } } },
      { $sort: { sent: -1, _id: 1 } }
    ]);
    for (const row of rows) row.owner = toId(row._id);
    await User.populate(rows, { path: '_id', model: User, select: 'name' });
    res.json(rows.map(row => ({ ...row, rate: Math.round(row.accepted * 1000 / row.sent) / 10 })));
  } catch (error) { next(error); }
});

function profileMatch(value) {
  if (typeof value !== 'string') return null;
  const slug = /^https:\/\/(?:www\.)?linkedin\.com\/in\/([a-z0-9_%.-]{1,200})\/?(?:[?#].*)?$/i.exec(value)?.[1];
  return slug && new RegExp('^https://(?:www\\.)?linkedin\\.com/in/' + escapeRegex(slug) + '/?(?:[?#].*)?$', 'i');
}

router.get('/linkedin/profile', async (req, res, next) => {
  try {
    const linkedinProfile = profileMatch(req.query.url);
    if (!linkedinProfile) return res.sendStatus(400);
    const scope = ownerScope(req);
    if (req.user.designation === 'Manager') scope.recruiterId = { $in: [...await sourcingTeam(req.user), req.user._id] };
    const rows = await SourcedCandidate.find({ ...scope, linkedinProfile })
      .select('name requirementId recruiterId contactSource status linkedinStage linkedinDueAt linkedinOutcome linkedinFollowedUpAt linkedinSnoozedUntil recruiterNotes designation currentCompany location')
      .sort({ createdAt: -1 }).limit(100).lean();
    const jobs = await Job.find(scopedQuery(recruiterJobQuery(req.user, req.followUpRequirementIds),
      { _id: { $in: rows.map(row => row.requirementId) } })).select('title').lean();
    const titles = new Map(jobs.map(job => [toId(job), job.title]));
    const visible = rows.filter(row => titles.has(toId(row.requirementId)));
    await User.populate(visible, { path: 'recruiterId', model: User, select: 'name' });
    res.json({ actor: { id: req.user._id, name: req.user.name, role: req.user.designation }, matches: visible.map(row => ({ ...row, title: titles.get(toId(row.requirementId)) })) });
  } catch (error) { next(error); }
});

router.get('/linkedin', async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const { stage, requirementId } = req.query;
    const match = await pendingLinkedIn(req, requirementId === undefined);
    if (stage !== undefined) {
      if (!['waiting', 'accepted', 'messaged'].includes(stage)) return res.sendStatus(400);
      match.linkedinStage = stage === 'waiting' ? { $in: ['waiting', null] } : stage;
    }
    if (requirementId !== undefined || !stage) {
      const job = await assertJobAccess(req, requirementId);
      if (!job) return res.sendStatus(404);
      match.requirementId = job._id;
    }
    const filter = isObjectId(req.query.owner) ? [{ $match: { recruiterId: new mongoose.Types.ObjectId(req.query.owner) } }] : [];
    const [result] = await SourcedCandidate.aggregate([
      { $match: match },
      { $project: { name: 1, linkedinProfile: 1, linkedinStage: 1, linkedinDueAt: 1, linkedinFollowedUpAt: 1, recruiterId: 1, requirementId: 1, createdAt: 1 } },
      { $facet: {
        counts: [{ $group: { _id: '$recruiterId', count: { $sum: 1 } } }],
        rows: [...filter, { $sort: { linkedinDueAt: 1, createdAt: 1, _id: 1 } }, { $skip: (page - 1) * 10 }, { $limit: 10 }]
      } }
    ]);
    await User.populate(result.counts, { path: '_id', model: User, select: 'name' });
    if (!requirementId && result.rows.length) {
      const jobs = await Job.find({ _id: { $in: result.rows.map(row => row.requirementId) } })
        .select('title clientId').populate('clientId', 'companyName name clientName').lean();
      const labels = new Map(jobs.map(job => [toId(job), [job.title, job.clientId?.companyName ||
        job.clientId?.name || job.clientId?.clientName].filter(Boolean).join(' / ')]));
      for (const row of result.rows) row.requirementTitle = labels.get(toId(row.requirementId)) || 'Requirement unavailable';
    }
    res.json(result);
  } catch (error) { next(error); }
});

router.patch('/candidates/:candidateId/linkedin', async (req, res, next) => {
  try {
    const { stage, companionActor, companionProfile } = req.body;
    if (companionActor && companionActor !== toId(req.user)) return res.sendStatus(403);
    const previous = { notes: null, snooze: null, resume: null, sent: 'saved', accepted: 'waiting', messaged: 'accepted', completed: 'messaged', followup: 'messaged', replied: null, not_interested: null };
    if (!Object.hasOwn(previous, stage) || typeof stage !== 'string' || !isObjectId(req.params.candidateId)) return res.sendStatus(400);
    const job = await assertJobAccess(req, req.body.requirementId);
    if (!job) return res.sendStatus(404);
    const match = { ...await pendingLinkedIn(req), requirementId: job._id };
    match._id = req.params.candidateId;
    if (companionActor) {
      match.linkedinProfile = profileMatch(companionProfile);
      if (!match.linkedinProfile) return res.sendStatus(400);
    }
    // Snoozing hides a task from queues but never prevents a real update.
    delete match.$and;
    if (stage === 'notes') {
      const { recruiterNotes, originalNotes } = req.body;
      if (typeof recruiterNotes !== 'string' || recruiterNotes.length > 2000 || typeof originalNotes !== 'string')
        return res.sendStatus(400);
      delete match.status;
      delete match.linkedinStage;
      match.recruiterNotes = originalNotes || { $in: [null, ''] };
      const result = await SourcedCandidate.updateOne(match, { $set: { recruiterNotes: recruiterNotes.trim() } });
      return res.sendStatus(result.matchedCount ? 204 : 409);
    }
    if (stage === 'snooze' || stage === 'resume') {
      const { days } = req.body;
      if (stage === 'snooze' && ![1, 3, 7].includes(days)) return res.sendStatus(400);
      if (stage === 'resume') match.linkedinSnoozedUntil = { $gt: new Date() };
      const until = stage === 'resume' ? null : new Date(Date.now() + days * 86400000);
      const result = await SourcedCandidate.updateOne(match, { $set: {
        linkedinSnoozedUntil: until, linkedinDueAt: until || new Date(),
        linkedinUpdatedBy: req.user._id, linkedinUpdatedAt: new Date()
      } });
      return res.sendStatus(result.modifiedCount ? 204 : 409);
    }
    if (stage === 'accepted') match.$or = [{ linkedinStage: 'waiting' }, { linkedinStage: null }];
    else if (previous[stage]) match.linkedinStage = previous[stage];
    if (stage === 'followup') match.linkedinFollowedUpAt = null;
    const closed = ['completed', 'replied', 'not_interested'].includes(stage);
    const now = new Date();
    const result = await SourcedCandidate.updateOne(match, { $set: {
      linkedinStage: closed ? 'completed' : stage === 'sent' ? 'waiting' : stage === 'followup' ? 'messaged' : stage,
      linkedinSnoozedUntil: null,
      ...(stage === 'sent' && { linkedinSentAt: now }),
      ...(stage === 'accepted' && { linkedinAcceptedAt: now }),
      linkedinUpdatedAt: now, linkedinUpdatedBy: req.user._id,
      linkedinDueAt: closed ? null : new Date(now.getTime() + (stage === 'accepted' ? 0 : (stage === 'sent' ? 2 : 3) * 86400000)),
      ...(stage === 'messaged' && { linkedinMessagedAt: now }),
      ...(stage === 'followup' && { linkedinFollowedUpAt: now }),
      ...(stage === 'completed' && { linkedinFinalFollowUpAt: now }),
      ...(closed && { linkedinOutcome: stage })
    } });
    res.sendStatus(result.modifiedCount ? 204 : 409);
  } catch (error) { next(error); }
});

router.get("/requirements", async (req, res) => {
  try {
    const { search = "", status = "all", location = "", page = 1, limit = 10 } = req.query;
    let query = { ...recruiterJobQuery(req.user, req.followUpRequirementIds) };
    if (status && status !== "all") query.status = status;
    if (search) query.title = new RegExp(escapeRegex(search), "i");
    if (location) query["location.name"] = new RegExp(escapeRegex(location), "i");

    const { from = "", to = "", dateBy = "candidate" } = req.query;
    let datedCounts;
    if (from || to) {
      let createdAt;
      try { createdAt = reportDateRange(from, to); }
      catch (error) { return res.status(400).json({ message: error.message }); }
      if (dateBy === "requirement") query.createdAt = createdAt;
      else if (dateBy === "candidate") {
        datedCounts = await SourcedCandidate.aggregate([
          { $match: scopedQuery(ownerScope(req), { createdAt }) },
          { $group: { _id: "$requirementId", count: { $sum: 1 } } },
        ]);
        query = scopedQuery(query, { _id: { $in: datedCounts.map(row => row._id) } });
      } else return res.status(400).json({ message: "Invalid date filter" });
    }

    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 50);
    const skip = (pageNum - 1) * limitNum;

    const [jobs, totalJobs] = await Promise.all([
      Job.find(query).populate("clientId", "companyName name clientName").sort({ createdAt: -1 }).skip(skip).limit(limitNum).lean(),
      Job.countDocuments(query),
    ]);
    const jobIds = jobs.map((job) => job._id);
    const [candidateCounts, pendingCounts] = await Promise.all([
      datedCounts || SourcedCandidate.aggregate([
        { $match: scopedQuery({ requirementId: { $in: jobIds } }, ownerScope(req)) },
        { $group: { _id: "$requirementId", count: { $sum: 1 } } },
      ]),
      FollowUp.aggregate([
        { $match: scopedQuery({ requirementId: { $in: jobIds }, status: "Pending" }, ownerScope(req)) },
        { $group: { _id: "$requirementId", count: { $sum: 1 } } },
      ]),
    ]);
    const candidateCountMap = new Map(candidateCounts.map((item) => [String(item._id), item.count]));
    const pendingCountMap = new Map(pendingCounts.map((item) => [String(item._id), item.count]));

    res.json({
      success: true,
      requirements: jobs.map((job) => buildJobSummary(job, {
        candidateCount: candidateCountMap.get(String(job._id)) || 0,
        pendingFollowUpsCount: pendingCountMap.get(String(job._id)) || 0,
      })),
      currentPage: pageNum,
      totalPages: Math.ceil(totalJobs / limitNum),
      totalJobs,
    });
  } catch (error) {
    console.error("Follow-up requirements error:", error);
    res.status(500).json({ success: false, message: "Failed to load requirements" });
  }
});

router.get("/report", async (req, res) => {
  if (!["Admin", "Manager", "Mentor"].includes(req.user.designation)) return res.status(403).json({ message: "Not allowed" });
  try {
    const { from = '', to = '', recruiterId = '', mentorId = '' } = req.query;
    let dates;
    try { dates = reportDateRange(from, to); } catch (error) { return res.status(400).json({ message: error.message }); }
    if ([recruiterId, mentorId].some(id => id && !isObjectId(id))) return res.status(400).json({ message: "Invalid staff filter" });
    const staff = await User.find(req.user.designation === 'Mentor' ? { _id: { $in: req.followUpTeamIds } } : {}).select('_id name designation reporter secondary_managers isDisabled').lean();
    const mentors = staff.filter(member => member.designation === 'Mentor');
    const recruiters = staff.filter(member => member.designation === 'Recruiter' && !member.isDisabled);
    if ((recruiterId && !recruiters.some(member => toId(member) === recruiterId)) || (mentorId && !mentors.some(member => toId(member) === mentorId))) return res.status(400).json({ message: "Staff filter is outside your access" });
    const actors = staff.filter(member => (!recruiterId || toId(member) === recruiterId) && (!mentorId || toId(member) === mentorId || toId(member.reporter) === mentorId || (member.secondary_managers || []).some(id => toId(id) === mentorId))).map(member => member._id);
    const requirementScope = scopedQuery(
      recruiterJobQuery(req.user, req.followUpRequirementIds),
      recruiterId ? { $or: [{ assignedRecruiters: recruiterId }, { leadRecruiter: recruiterId }] } : {},
    );
    const jobs = await Job.find({ ...requirementScope, status: 'Open' }).select('_id title clientId').populate('clientId', 'companyName name clientName').sort({ createdAt: -1 }).lean();
    const jobIds = jobs.map(job => job._id);
    const base = { requirementId: { $in: jobIds }, recruiterId: { $in: actors } };
    const dated = Object.keys(dates).length ? { createdAt: dates } : {};
    const [added, sent] = await Promise.all([
      SourcedCandidate.aggregate([
        { $match: { ...base, ...dated } },
        { $project: { candidate: '$_id', requirementId: 1, shine: { $cond: [{ $eq: ['$contactSource', 'Shine'] }, 1, 0] } } },
        // Addition logs preserve counts when a sourced profile is converted to lineup.
        { $unionWith: { coll: ActivityLog.collection.name, pipeline: [
          { $match: { jobId: { $in: jobIds }, userId: { $in: actors }, actionType: 'candidate_created', targetModel: 'SourceCandidate', ...dated } },
          { $project: { candidate: '$targetId', requirementId: '$jobId' } },
        ] } },
        { $group: { _id: { job: '$requirementId', candidate: '$candidate' }, shine: { $max: '$shine' } } },
        { $group: { _id: '$_id.job', count: { $sum: 1 }, shine: { $sum: '$shine' } } },
      ]),
      Communication.aggregate([
        { $match: { ...base, status: 'sent', channel: { $in: ['EMAIL', 'WHATSAPP'] }, ...(Object.keys(dates).length ? { sentAt: dates } : {}) } },
        { $group: { _id: { job: '$requirementId', candidate: '$candidateId' }, emailed: { $max: { $cond: [{ $eq: ['$channel', 'EMAIL'] }, 1, 0] } }, whatsapp: { $max: { $cond: [{ $eq: ['$channel', 'WHATSAPP'] }, 1, 0] } } } },
        { $group: { _id: '$_id.job', emailed: { $sum: '$emailed' }, whatsapp: { $sum: '$whatsapp' } } },
      ]),
    ]);
    const byShine = new Map(added.map(row => [toId(row._id), row.shine]));
    const rows = buildReportRows(jobs, added, sent).map(row => ({ ...row, shine: byShine.get(toId(row.requirementId)) || 0 }));
    res.json({ rows, recruiters: recruiters.map(({ _id, name }) => ({ _id, name })), mentors: mentors.map(({ _id, name }) => ({ _id, name })) });
  } catch (error) {
    console.error('Follow-up report error:', error);
    res.status(500).json({ message: 'Unable to load follow-up report' });
  }
});

router.get('/email-operations', async (req, res) => {
  if (req.user.designation !== 'Admin') return res.status(403).json({ message: 'Admin only' });
  try {
    const dates = reportDateRange(req.query.from || '', req.query.to || '');
    const match = { channel: 'EMAIL', sequenceId: { $type: 'string' }, ...(Object.keys(dates).length ? { createdAt: dates } : {}) };
    if (req.query.recruiterId) {
      if (!isObjectId(req.query.recruiterId)) return res.status(400).json({ message: 'Invalid recruiter' });
      match.recruiterId = new mongoose.Types.ObjectId(req.query.recruiterId);
    }
    const counts = await Communication.aggregate([{ $match: match }, { $group: { _id: '$status', count: { $sum: 1 } } }]);
    const recent = await Communication.find(match).select('candidateId requirementId recruiterId recipient sequenceId sequenceName sequenceStep status sentAt scheduledAt stopReason replyDetectedAt replyCheckError replyCheckedAt createdAt').populate('recruiterId', 'name').populate('requirementId', 'title').sort({ createdAt: -1 }).limit(100).lean();
    const suppressions = await EmailSuppression.find({}).select('email reason createdAt').sort({ createdAt: -1 }).limit(200).lean();
    res.json({ counts, recent, suppressions });
  } catch (error) { res.status(error.message?.includes('date') ? 400 : 500).json({ message: 'Unable to load email operations report' }); }
});

router.post('/suppressions', async (req, res) => {
  if (req.user.designation !== 'Admin') return res.status(403).json({ message: 'Admin only' });
  try { await suppressEmail(req.body.email, req.body.reason, req.user._id); res.json({ success: true }); }
  catch (error) { res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to suppress email' }); }
});
router.delete('/suppressions/:id', async (req, res) => {
  if (req.user.designation !== 'Admin') return res.status(403).json({ message: 'Admin only' });
  if (!isObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid suppression' });
  try { await EmailSuppression.deleteOne({ _id: req.params.id }); res.json({ success: true }); }
  catch { res.status(500).json({ message: 'Unable to remove suppression' }); }
});
router.patch('/candidates/:candidateId/consent',async(req,res,next)=>{
 try{
 const {candidate}=await assertCandidateAccess(req,req.params.candidateId)
 if(!candidate)return res.sendStatus(404)
 const consent=req.body.consent
 if(!['Agreed','Do not contact'].includes(consent))return res.sendStatus(400)
 if(candidate.consent==='Do not contact'&&req.user.designation!=='Admin')return res.status(403).json({message:'Admin review required to restore contact.'})
 const address=getCandidateField(candidate,['email','Email'])
 if(consent==='Do not contact'&&address)await suppressEmail(address,'declined',req.user._id)
 const filter={_id:candidate._id}
 if(req.user.designation!=='Admin'&&consent==='Agreed')filter.consent={$ne:'Do not contact'}
 const result=await SourcedCandidate.updateOne(filter,{$set:{consent,consentAt:new Date(),consentBy:req.user._id}})
 if(!result.matchedCount)return res.sendStatus(409)
 res.json({consent})
 }catch(e){next(e)}
})
router.post('/candidates/:candidateId/suppress-email', async (req, res) => {
  try {
    const { candidate } = await assertCandidateAccess(req, req.params.candidateId);
    if (!candidate) return res.status(404).json({ message: 'Candidate not found' });
    await suppressEmail(getCandidateField(candidate, ['email', 'Email']), req.body.reason, req.user._id);
    res.json({ success: true });
  } catch (error) { res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to stop email' }); }
});

// Calendar dates are entered as YYYY-MM-DD. Derive urgency without a write on every read.
function followUpDay() {
  const start = new Date();
  start.setHours(0,0,0,0);
  const end = new Date(start);
  end.setHours(23,59,59,999);
  return { start, end };
}
function displayDueStatus(items, start = followUpDay().start) {
  for (const item of items) {
    if (["Pending","Overdue"].includes(item.status) && item.dueDate)
      item.status = item.dueDate < start ? "Overdue" : "Pending";
  }
  return items;
}
router.get("/summary", async (req, res) => {
  try {
    const { start, end } = followUpDay();
    const base = ownerScope(req);
    const count = (...conditions) => ({ $sum: { $cond: [{ $and: conditions }, 1, 0] } });
    const pending = { $in: ["$status", ["Pending","Overdue"]] };
    const channel = type => count(pending, { $eq: ["$type", type] });
    const [totals, stages] = await Promise.all([
      FollowUp.aggregate([
        { $match: { ...base, $or: [
          { status: { $in: ["Pending","Overdue"] } },
          { status: "Completed", completedAt: { $gte: start, $lte: end } }
        ] } },
        { $group: {
          _id: null,
          todays: count(pending, { $gte: ["$dueDate", start] }, { $lte: ["$dueDate", end] }),
          overdue: count(pending, { $lt: ["$dueDate", start] }),
          pendingCalls: channel("Call"),
          pendingEmails: channel("Email"),
          pendingWhatsApp: channel("WhatsApp"),
          completedToday: count({ $eq: ["$status", "Completed"] })
        } }
      ]),
      pendingLinkedIn(req, true).then(match => SourcedCandidate.aggregate([
        { $match: match },
        { $group: { _id: { $ifNull: ['$linkedinStage', 'waiting'] }, count: { $sum: 1 } } }
      ])),
    ]);
    const { todays=0, overdue=0, pendingCalls=0, pendingEmails=0, pendingWhatsApp=0, completedToday=0 } = totals[0] || {};
    const linkedin = { waiting: 0, accepted: 0, messaged: 0 };
    for (const stage of stages) {
      if (Object.hasOwn(linkedin, stage._id)) linkedin[stage._id] = stage.count;
    }
    const pendingLinkedInCount = linkedin.waiting + linkedin.accepted + linkedin.messaged;
    res.json({ success: true, summary: { todays, overdue, pendingCalls, pendingEmails, pendingWhatsApp, completedToday, linkedin, pendingLinkedIn: pendingLinkedInCount } });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to load summary" });
  }
});

router.get("/requirements/:requirementId", async (req, res) => {
  try {
    const job = await assertJobAccess(req, req.params.requirementId);
    if (!job) return res.status(404).json({ success: false, message: "Requirement not found" });
    const cleanJob = { ...job };
    delete cleanJob.assignedRecruiters;
    delete cleanJob.assignedMentors;
    delete cleanJob.leadRecruiter;
    delete cleanJob.CreatedBy;
    delete cleanJob.UpdatedBy;
    res.json({ success: true, requirement: { ...cleanJob, summary: buildJobSummary(job) } });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to load requirement" });
  }
});

router.get("/requirements/:requirementId/candidates/check-duplicate", async (req, res) => {
  try {
    const job = await assertJobAccess(req, req.params.requirementId);
    if (!job) return res.status(404).json({ success: false, message: "Requirement not found" });

    const { email = "", phone = "", candidateId } = req.query;
    if (candidateId) {
      const access = await assertCandidateAccess(req, candidateId);
      if (!access.candidate || toId(access.job._id) !== toId(job._id)) return res.status(404).json({ success: false, message: "Candidate not found" });
    }
    const matchConditions = buildCandidateMatchConditions(email, phone);
    if (matchConditions.length === 0) {
      return res.json({ success: true, hasDuplicate: false, duplicates: [] });
    }

    const additionBlock = await getCandidateAdditionBlock(req, job, email, phone, true, candidateId || null);

    const duplicates = await SourcedCandidate.find({ $or: matchConditions, ...(candidateId ? { _id: { $ne: candidateId } } : {}) })
      .populate("recruiterId", "name email designation")
      .populate("requirementId", "title")
      .sort({ createdAt: 1 })
      .lean();

    const formatted = duplicates.map((d) => ({
      _id: d._id,
      name: d.name || "Candidate",
      email: d.email,
      phone: d.phoneNumber,
      createdAt: d.createdAt,
      isSameRequirement: toId(d.requirementId?._id || d.requirementId) === toId(job._id),
      isSameRecruiter: toId(d.recruiterId?._id || d.recruiterId) === toId(req.user._id),
      requirementTitle: d.requirementId?.title || "Requirement",
      addedBy: {
        _id: d.recruiterId?._id || d.recruiterId,
        name: d.recruiterId?.name || "Unknown User",
        email: d.recruiterId?.email || "",
        designation: d.recruiterId?.designation || "",
      },
    }));

    res.json({
      success: true,
      ...additionBlock,
      hasDuplicate: additionBlock.duplicateSource === "normal" || (req.user.designation !== "Recruiter" && formatted.length > 0),
      duplicates: req.user.designation === "Recruiter" ? formatted.map(d => ({ isSameRequirement: d.isSameRequirement, isSameRecruiter: d.isSameRecruiter })) : formatted,
    });
  } catch (error) {
    console.error("Check duplicate error:", error);
    res.status(500).json({ success: false, message: "Failed to check duplicate" });
  }
});

router.get('/requirements/:requirementId/email-replies', async (req, res) => {
  try {
    const job = await assertJobAccess(req, req.params.requirementId);
    if (!job) return res.status(404).json({ message: 'Requirement not found' });
    const replies = await Communication.aggregate([
      { $match: { ...candidateJobScope(req, job._id), channel: 'EMAIL', replyDetectedAt: { $type: 'date' } } },
      { $group: { _id: '$candidateId', email: { $first: '$recipient' }, respondedAt: { $max: '$replyDetectedAt' } } },
      { $sort: { respondedAt: -1, _id: 1 } },
    ]);
    const ids = replies.map(reply => reply._id).filter(Boolean);
    const [sourced, converted] = await Promise.all([
      SourcedCandidate.find({ _id: { $in: ids } }).select('name email phoneNumber').lean(),
      CandidateByJob.find({ _id: { $in: ids } }).select('dynamicFields').lean(),
    ]);
    const profiles = new Map([...converted, ...sourced].map(candidate => [String(candidate._id), candidate]));
    res.set('Cache-Control', 'no-store');
    res.json({ replies: replies.map(reply => {
      const candidate = profiles.get(String(reply._id)) || {};
      return { candidateId: reply._id, name: getCandidateField(candidate, ['name', 'candidateName', 'CandidateName', 'Name']) || 'Candidate unavailable', email: reply.email, phone: getCandidateField(candidate, ['phoneNumber', 'Phone', 'phone', 'Mobile', 'mobile']), respondedAt: reply.respondedAt };
    }) });
  } catch { res.status(500).json({ message: 'Unable to load candidate email responses' }); }
});

router.get("/requirements/:requirementId/candidates", async (req, res) => {
  try {
    const job = await assertJobAccess(req, req.params.requirementId);
    if (!job) return res.status(404).json({ success: false, message: "Requirement not found" });

    // This endpoint returns sourced profiles only. Keep the selected requirement
    // and the user's access scope as separate predicates so neither can override
    // the other (especially for mentors with access to several requirements).
    const candidateScope = candidateJobScope(req, job._id);
    const candidates = await SourcedCandidate.find(candidateScope)
      .populate("recruiterId", "name email designation")
      .sort({ createdAt: -1 })
      .lean();

    const candidateIds = candidates.map((c) => c._id);
    const snapshot = await getCandidateCommunicationSnapshot(candidateIds, candidateScope);

    const emails = candidates.map((c) => c.email).filter(Boolean);
    const phones = candidates.map((c) => c.phoneNumber).filter(Boolean);

    let allDuplicates = [];
    if (emails.length > 0 || phones.length > 0) {
      const or = [];
      if (emails.length > 0) {
        or.push({ email: { $in: emails.map((e) => new RegExp(`^${escapeRegex(e.trim())}$`, "i")) } });
      }
      if (phones.length > 0) {
        const phoneRegexes = phones.map((p) => buildPhoneRegex(p)).filter(Boolean);
        if (phoneRegexes.length > 0) {
          or.push({ phoneNumber: { $in: phoneRegexes } });
        }
      }
      if (or.length > 0) {
        allDuplicates = await SourcedCandidate.find(scopedQuery({ $or: or }, candidateScope))
          .populate("recruiterId", "name email designation")
          .populate("requirementId", "title")
          .sort({ createdAt: 1 })
          .lean();
      }
    }

    const enrichedCandidates = candidates.map((candidate) => {
      const candEmail = String(candidate.email || "").toLowerCase().trim();
      const candDigits = String(candidate.phoneNumber || "").replace(/\D/g, "");
      const candLast10 = candDigits.length >= 10 ? candDigits.slice(-10) : candDigits;

      const matches = allDuplicates.filter((other) => {
        if (toId(other._id) === toId(candidate._id)) return false;
        const otherEmail = String(other.email || "").toLowerCase().trim();
        const otherDigits = String(other.phoneNumber || "").replace(/\D/g, "");
        const otherLast10 = otherDigits.length >= 10 ? otherDigits.slice(-10) : otherDigits;

        const emailMatch = Boolean(candEmail && otherEmail && candEmail === otherEmail);
        const phoneMatch = Boolean(candLast10 && otherLast10 && candLast10 === otherLast10);
        return emailMatch || phoneMatch;
      });

      const hasDuplicates = matches.length > 0;
      const allGroup = [candidate, ...matches].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
      const isOriginal = allGroup[0] && toId(allGroup[0]._id) === toId(candidate._id);
      const originalCandidate = allGroup[0];

      const duplicateProfiles = matches.map((m) => ({
        _id: m._id,
        name: m.name || "Candidate",
        email: m.email,
        phone: m.phoneNumber,
        createdAt: m.createdAt,
        isSameRequirement: toId(m.requirementId?._id || m.requirementId) === toId(job._id),
        requirementTitle: m.requirementId?.title || "Requirement",
        addedBy: {
          _id: m.recruiterId?._id || m.recruiterId,
          name: m.recruiterId?.name || "Unknown User",
          email: m.recruiterId?.email || "",
          designation: m.recruiterId?.designation || "",
        },
      }));

      return buildCandidateSummary(candidate, {
        isOwner: toId(candidate.recruiterId?._id || candidate.recruiterId) === toId(req.user._id),
        isDuplicate: hasDuplicates,
        isOriginal: hasDuplicates ? isOriginal : false,
        duplicateCount: hasDuplicates ? allGroup.length : 1,
        duplicateProfiles,
        originalAddedBy: hasDuplicates && !isOriginal ? {
          _id: originalCandidate?.recruiterId?._id || originalCandidate?.recruiterId,
          name: originalCandidate?.recruiterId?.name || "Unknown User",
          email: originalCandidate?.recruiterId?.email || "",
          createdAt: originalCandidate?.createdAt,
        } : null,
        ...(snapshot.get(String(candidate._id)) || {}),
      });
    });

    res.json({
      success: true,
      candidates: req.user.designation === "Recruiter" ? enrichedCandidates.map(({ duplicateProfiles, originalAddedBy, duplicateCount, isOriginal, ...candidate }) => ({ ...candidate, isDuplicate: false })) : enrichedCandidates,
    });
  } catch (error) {
    console.error("Follow-up candidates load error:", error);
    res.status(500).json({ success: false, message: "Failed to load candidates" });
  }
});

router.get('/companion/session', (req, res) => {
  const { _id, name, designation } = req.user;
  res.json({ id: _id, name, role: designation });
});

// Check contacts before accepting a resume. Only return the decision, never other candidates' details.
router.post('/requirements/:requirementId/shine-check', async (req, res, next) => {
  try {
    const job = await assertJobAccess(req, req.params.requirementId);
    if (!job || job.status !== 'Open') return res.sendStatus(404);
    if (req.body.companionActor !== toId(req.user)) return res.sendStatus(403);
    const contact = validateCandidateContact({ ...req.body, contactSource: 'Shine' }, { hasResume: true });
    if (contact.error) return res.status(400).json({ message: contact.error });
    const { email, phoneNumber } = contact.data;
    const block = await getCandidateAdditionBlock(req, job, email, phoneNumber, false);
    if (!block.canAdd) return res.status(409).json({ message: block.message });
    const conditions = buildCandidateMatchConditions(email, phoneNumber);
    if (await SourcedCandidate.exists({ requirementId: job._id, $or: conditions }))
      return res.status(409).json({ message: 'Email or phone already exists on this requirement.' });
    res.json({ duplicate: Boolean(await SourcedCandidate.exists({ $or: conditions })) });
  } catch (error) { next(error); }
});

router.post("/requirements/:requirementId/candidates", upload.single("resume"), async (req, res) => {
  try {
    const job = await assertJobAccess(req, req.params.requirementId);
    if (!job) return res.status(404).json({ success: false, message: "Requirement not found" });
    if (req.user.designation === "Recruiter" && job.status !== "Open") {
      return res.status(403).json({ success: false, message: "Candidates can only be added to open requirements" });
    }

    let owner = req.user;
    if (req.user.designation !== 'Recruiter') {
      owner = (await allocatedRecruiters(req.user, job)).find(r => toId(r) === req.body.recruiterId);
      if (!owner) return res.status(403).json({ message: 'Choose an allocated recruiter on your team.' });
    } else if (req.body.recruiterId && req.body.recruiterId !== toId(req.user)) {
      return res.sendStatus(403);
    }
    const validated = validateCandidateContact(req.body, { hasResume: Boolean(req.file) });
    if (validated.error) return res.status(400).json({ success: false, message: validated.error });
    const { name, email: cleanEmail, phoneNumber: cleanPhone, linkedinProfile, contactSource } = validated.data;
    const profileFields = {};
    const fromShine = req.body.companionSource === 'Shine';
    if (fromShine) {
      if (req.body.companionActor !== toId(req.user)) return res.sendStatus(403);
      if (contactSource !== 'Shine' || job.status !== 'Open' || !name || linkedinProfile)
        return res.status(400).json({ message: 'Choose an open requirement and enter a Shine candidate name.' });
      for (const field of ['designation', 'currentCompany', 'location', 'preferredLocation', 'experience',
        'currentSalary', 'expectedSalary', 'noticePeriod', 'education', 'skills', 'recruiterNotes']) {
        const value = req.body[field] ?? '';
        const limit = ['skills', 'recruiterNotes'].includes(field) ? 2000 : 160;
        if (typeof value !== 'string' || value.length > limit)
          return res.status(400).json({ message: 'Invalid profile field: ' + field });
        if (value.trim()) profileFields[field] = field === 'skills'
          ? [...new Set(value.split(/[,;\n]/).map(s => s.trim()).filter(Boolean))] : value.trim();
      }
      if (await SourcedCandidate.exists({ requirementId: job._id, $or: buildCandidateMatchConditions(cleanEmail, cleanPhone) }))
        return res.status(409).json({ message: 'Email or phone already exists on this requirement.' });
    } else if (req.body.fromCompanion === true) {
      if (req.body.saveOnly !== undefined && typeof req.body.saveOnly !== 'boolean') return res.sendStatus(400);
      for (const key of ['designation', 'currentCompany', 'location', 'recruiterNotes']) {
        const value = req.body[key];
        if (value === undefined) continue;
        if (typeof value !== 'string' || value.length > (key === 'recruiterNotes' ? 2000 : 160)) return res.sendStatus(400);
        profileFields[key] = value.trim();
      }
      if (req.body.saveOnly) profileFields.linkedinStage = 'saved';
      else profileFields.linkedinSentAt = new Date();
      if (req.body.companionActor !== toId(req.user)) return res.sendStatus(403);
      const profile = contactSource === 'LinkedIn' && profileMatch(linkedinProfile);
      if (!profile || job.status !== 'Open') return res.sendStatus(400);
      if (await SourcedCandidate.exists({ requirementId: job._id, linkedinProfile: profile }))
        return res.status(409).json({ message: 'This profile is already on this requirement.' });
    }
    const matchConditions = buildCandidateMatchConditions(cleanEmail, cleanPhone);

    const additionBlock = await getCandidateAdditionBlock({ user: { _id: owner._id, designation: 'Recruiter' } }, job, cleanEmail, cleanPhone);
    if (!additionBlock.canAdd) return res.status(409).json({ success: false, ...additionBlock });

    const existingCandidates = matchConditions.length ? await SourcedCandidate.find({ $or: matchConditions })
      .populate("recruiterId", "name email designation")
      .populate("requirementId", "title")
      .sort({ createdAt: 1 })
      .lean() : [];

    const isDuplicate = existingCandidates.length > 0;
    const earliestCandidate = isDuplicate ? existingCandidates[0] : null;
    const previousAdderName = earliestCandidate?.recruiterId?.name || "another user";

    const candidate = await SourcedCandidate.create({
      requirementId: job._id,
      recruiterId: owner._id,
      resumeFileUrl: req.file?.location || req.file?.path || null,
      name,
      email: cleanEmail,
      phoneNumber: cleanPhone,
      linkedinProfile,
      ...profileFields,
      ...(contactSource === 'LinkedIn' && !profileFields.linkedinStage && { linkedinDueAt: new Date(Date.now() + 2 * 86400000) }),
      contactSource,
      sourceType: "Follow-up Upload",
      isDuplicate: isDuplicate,
      originalCandidateId: earliestCandidate ? earliestCandidate._id : null,
    });

    if (isDuplicate) {
      await SourcedCandidate.updateMany(
        { _id: { $in: existingCandidates.map((c) => c._id) } },
        { $set: { isDuplicate: true } }
      );
    }

    const activityDesc = isDuplicate
      ? `Duplicate candidate profile added by ${req.user.name} (Previously added by ${previousAdderName})`
      : "Sourced candidate added from Follow-ups";

    logActivity(req.user._id, "created", "source-candidate", activityDesc, candidate._id, "SourceCandidate", {
      actionType: "candidate_created",
      jobId: job._id,
      performedByRole: req.user.designation,
      metadata: {
        source: "recruiter_followups",
        sourceCandidateId: candidate._id,
        isDuplicate,
        previouslyAddedBy: previousAdderName,
        originalCandidateId: earliestCandidate?._id,
      },
    });

    const populatedCandidate = await SourcedCandidate.findById(candidate._id)
      .populate("recruiterId", "name email designation")
      .lean();

    const formattedPrevious = existingCandidates.map((c) => ({
      _id: c._id,
      name: c.name || "Candidate",
      email: c.email,
      phone: c.phoneNumber,
      createdAt: c.createdAt,
      requirementTitle: c.requirementId?.title || "Requirement",
      addedBy: {
        _id: c.recruiterId?._id || c.recruiterId,
        name: c.recruiterId?.name || "Unknown User",
        email: c.recruiterId?.email || "",
        designation: c.recruiterId?.designation || "",
      },
    }));

    res.status(201).json({
      success: true,
      message: req.user.designation === "Recruiter" ? "Candidate added successfully" : isDuplicate
        ? `Candidate profile added! Note: This profile was already added by ${previousAdderName}.`
        : "Candidate added successfully",
      isDuplicate: req.user.designation === "Recruiter" ? false : isDuplicate,
      ...(req.user.designation === "Recruiter" ? {} : { previouslyAddedBy: previousAdderName, previousProfiles: formattedPrevious }),
      candidate: buildCandidateSummary(populatedCandidate, { isOwner: toId(owner) === toId(req.user) }),
    });
  } catch (error) {
    console.error("Follow-up candidate create error:", error);
    res.status(500).json({ success: false, message: "Failed to add candidate" });
  }
});

router.patch("/candidates/:candidateId", upload.single("resume"), async (req, res) => {
  try {
    const { candidate, job } = await assertCandidateAccess(req, req.params.candidateId);
    if (!candidate) return res.status(404).json({ success: false, message: "Candidate not found" });
    const contactSource = req.body.contactSource ?? candidate.contactSource ?? null;
    const validated = validateCandidateContact({
      candidateName: candidate.name || '', email: candidate.email || '', phone: candidate.phoneNumber || '',
      linkedinProfile: candidate.linkedinProfile || '', ...req.body, contactSource,
    }, { hasResume: Boolean(req.file || candidate.resumeFileUrl), allowLegacySource: !candidate.contactSource && !contactSource });
    if (validated.error) return res.status(400).json({ success: false, message: validated.error });
    const { email, phoneNumber } = validated.data;
    const block = await getCandidateAdditionBlock(req, job, email, phoneNumber, true, candidate._id);
    if (!block.canAdd) return res.status(409).json({ success: false, ...block });
    const updates = validated.data;
    if (req.file) {
      await require('../services/recovery').version('source',{...candidate,requirementId:job._id},'resumeFileUrl',req.user)
      updates.resumeFileUrl = req.file.location || req.file.path;
    }
    const updated = await SourcedCandidate.findOneAndUpdate({ _id: candidate._id }, { $set: updates }, { new: true, runValidators: true }).populate("recruiterId", "name email designation").lean();
    if (!updated) return res.status(404).json({ success: false, message: "Candidate not found" });
    // Already-sent or in-flight messages retain their original recipient.
    const unsent = { candidateId: candidate._id, status: { $in: ["generated", "reviewed", "scheduled", "failed"] } };
    if (email.toLowerCase() !== String(candidate.email || '').trim().toLowerCase()) await Communication.updateMany({ ...unsent, channel: 'EMAIL' }, { $set: { status: 'stopped', stoppedAt: new Date(), stopReason: 'candidate_email_changed' } });
    if (phoneNumber !== String(candidate.phoneNumber || '').trim()) await Communication.updateMany({ ...unsent, channel: 'WHATSAPP' }, { $set: phoneNumber ? { recipient: normalizeWhatsAppPhone(phoneNumber) } : { status: 'stopped', stoppedAt: new Date(), stopReason: 'candidate_phone_removed' } });
    logActivity(req.user._id, "updated", "source-candidate", "Candidate profile updated", candidate._id, "SourceCandidate", { actionType: "candidate_updated", candidateId: candidate._id, jobId: job._id });
    res.json({ success: true, candidate: buildCandidateSummary(updated) });
  } catch (error) {
    console.error("Candidate update failed:", error);
    res.status(500).json({ success: false, message: "Failed to update candidate" });
  }
});

// Candidate deletion is restricted to administrators, including bulk requests.
router.delete("/requirements/:requirementId/candidates", async (req, res) => {
  if (req.user.designation !== "Admin") return res.status(403).json({ success: false, message: "Only admins can delete candidates" });
  try {
    const job = await assertJobAccess(req, req.params.requirementId);
    if (!job) return res.status(404).json({ success: false, message: "Requirement not found" });
    const ids = req.body.candidateIds;
    if (!Array.isArray(ids) || !ids.length || ids.length > 500 || ids.some(id => typeof id !== "string" || !isObjectId(id))) return res.status(400).json({ success: false, message: "Select valid candidates to delete (up to 500)" });
    const candidates = await SourcedCandidate.find({ _id: { $in: ids }, requirementId: job._id }).select("_id").lean();
    if (candidates.length !== new Set(ids).size) return res.status(400).json({ success: false, message: "Some selected candidates no longer exist in this requirement. Refresh and try again." });
    const candidateIds = candidates.map(candidate => candidate._id);
    await require('../services/recovery').remove('source',candidateIds,req.user,{requirementId:job._id})
    const result={deletedCount:candidateIds.length}
    logActivity(req.user._id, "deleted", "source-candidate", `Deleted ${result.deletedCount} candidate profiles`, job._id, "Job", { actionType: "candidates_deleted", jobId: job._id, performedByRole: req.user.designation, metadata: { candidateIds } });
    res.json({ success: true, deleted: result.deletedCount });
  } catch (error) {
    console.error("Candidate deletion failed:", error);
    res.status(500).json({ success: false, message: "Failed to delete candidates. Refresh and try again." });
  }
});

router.patch("/candidates/:candidateId/status", async (req, res) => {
  try {
    const { candidate, job } = await assertCandidateAccess(req, req.params.candidateId);
    if (!candidate) return res.status(404).json({ success: false, message: "Candidate not found" });
    const statuses = ["Not interested", "Wrong number", "No answer", "Busy", "Lineup"];
    if (!statuses.includes(req.body.status)) return res.status(400).json({ success: false, message: "Select a valid candidate status" });
    await SourcedCandidate.updateOne({ _id: candidate._id }, { $set: { status: req.body.status } });
    logActivity(req.user._id, "updated", "source-candidate", `Candidate status: ${req.body.status}`, candidate._id, "SourceCandidate", { actionType: "candidate_status_updated", candidateId: candidate._id, jobId: job._id, oldValue: candidate.status || "Sourced", newValue: req.body.status });
    res.json({ success: true, status: req.body.status });
  } catch (error) { res.status(500).json({ success: false, message: "Failed to update candidate status" }); }
});

router.get('/candidates/:candidateId/screening',async(req,res,next)=>{
 try{
  const {candidate,job}=await assertCandidateAccess(req,req.params.candidateId);
  if(!candidate)return res.sendStatus(404);
  res.json({questions:require('../services/workflow').rules(job),answers:candidate.screening||[],tags:candidate.pipelineTags||[]});
 }catch(e){next(e)}
});
router.patch('/candidates/:candidateId/screening',async(req,res,next)=>{
 try{
  const {candidate,job}=await assertCandidateAccess(req,req.params.candidateId);
  if(!candidate)return res.sendStatus(404);
  const {answers,tags}=req.body;
  const rules=require('../services/workflow').rules(job);
  if(!Array.isArray(answers)||answers.length!==rules.length||answers.some((a,i)=>typeof a?.answer!=='string'||a.answer.length>1500||a.question!==rules[i].question)||!Array.isArray(tags)||tags.length>30||tags.some(t=>typeof t!=='string'||t.length>40))return res.status(400).json({message:'Check answers and tags. Refresh if the questions changed.'});
  const result=await SourcedCandidate.updateOne({_id:candidate._id,updatedAt:candidate.updatedAt},{$set:{screening:answers,pipelineTags:[...new Set(tags)]}});
  res.sendStatus(result.matchedCount?204:409);
 }catch(e){next(e)}
});
router.get("/candidates/:candidateId/lineup" , async (req, res) => {
  try {
    const { candidate, job } = await assertCandidateAccess(req, req.params.candidateId);
    if (!candidate) return res.status(404).json({ success: false, message: "Candidate not found" });
    res.json({ success: true, ...getLineupForm(candidate, job), contactSource: candidate.contactSource || null, hasResume: Boolean(candidate.resumeFileUrl), jobTitle: job.title });
  } catch (error) { res.status(500).json({ success: false, message: "Failed to load mandatory fields" }); }
});

router.post("/candidates/:candidateId/lineup", async (req, res) => {
  try {
    const { candidate, job } = await assertCandidateAccess(req, req.params.candidateId);
    if (!candidate) return res.status(404).json({ success: false, message: "Candidate not found" });
    if (req.user.designation === "Recruiter" && job.status !== "Open") return res.status(403).json({ success: false, message: "Candidates can only be converted for open requirements" });
    const {profileSource, sourceField} = require('../utils/profileSource');
    const contactSource = profileSource(candidate.contactSource, req.body.contactSource);
    if (!contactSource) return res.status(400).json({success:false,message:"Select a profile source before converting."});
    const form = getLineupForm(candidate, job);
    const { errors, dynamicFields } = validateLineupFields(form.fields, { ...form.values, ...(req.body.dynamicFields || {}) });
    if (errors.length) return res.status(400).json({ success: false, message: "Complete the mandatory fields before converting", errors });
    for (const field of job.candidateFields || []) {
      if (sourceField(field.name)) dynamicFields[field.name] = contactSource;
    }
    const screening=candidate.screening||[];
    if(job.screeningQuestions?.length && require('../services/workflow').missing(job,screening).length) return res.status(400).json({message:'Save the required answers under Screening before Lineup.'});
    (job.screeningQuestions||[]).forEach((q,i)=>{dynamicFields['question_'+i]=screening.find(a=>a.question===q)?.answer||''});
    const pipelineEvents=[{action:'Sourced · '+contactSource,timestamp:candidate.createdAt}];
    for(const [key,label] of Object.entries({linkedinSentAt:'Request sent',linkedinAcceptedAt:'Accepted',linkedinMessagedAt:'Message sent',linkedinFollowedUpAt:'First follow-up',linkedinFinalFollowUpAt:'Final follow-up'})){
      if(candidate[key])pipelineEvents.push({action:'LinkedIn · '+label,timestamp:candidate[key]});
    }
    // Reuse the source ID: retries cannot create a second normal candidate.
    let normal = await CandidateByJob.findById(candidate._id);
    if (normal && toId(normal.jobId) !== toId(job._id)) return res.status(409).json({ success: false, message: "Candidate already belongs to another requirement" });
    if (!normal) {
      const block = await getCandidateAdditionBlock(req, job, dynamicFields.Email, dynamicFields.Phone, false);
      if (!block.canAdd) return res.status(409).json({ success: false, ...block });
      normal = await CandidateByJob.create({ _id: candidate._id, pipelineEvents, screening, pipelineTags:candidate.pipelineTags, jobId: job._id, createdBy: candidate.recruiterId?._id || candidate.recruiterId, sourceCreatedAt: candidate.createdAt, contactSource, dynamicFields, resumeUrl: candidate.resumeFileUrl, linkedinUrl: candidate.linkedinProfile, notes: "Converted to lineup from Follow-ups", status: "New" });
    }
    // Stop the source workflow before removing its profile. Preserve its history for audit.
    await Communication.updateMany({ candidateId: candidate._id, status: { $in: ["generated", "reviewed", "scheduled", "failed"] } }, { $set: { status: "stopped", stoppedAt: new Date(), stopReason: "converted_to_lineup" } });
    await FollowUp.updateMany({ candidateId: candidate._id, status: { $in: ["Pending", "Overdue"] } }, { $set: { status: "Cancelled" } });
    await SourcedCandidate.updateMany({ originalCandidateId: candidate._id }, { $set: { originalCandidateId: null } });
    const candidateCount = await CandidateByJob.countDocuments({ jobId: job._id });
    await Job.updateOne({ _id: job._id }, { $set: { candidateCount } });
    await SourcedCandidate.deleteOne({ _id: candidate._id });
    logActivity(req.user._id, "created", "candidate", "Converted sourced profile to lineup", normal._id, "CandidateByJob", { actionType: "candidate_created", candidateId: normal._id, jobId: job._id, metadata: { source: "followups_lineup", sourceCandidateId: candidate._id } });
    res.json({ success: true, candidateId: normal._id });
  } catch (error) {
    console.error("Lineup conversion failed:", error);
    res.status(error.code === 11000 ? 409 : 500).json({ success: false, message: error.code === 11000 ? "Conversion is already in progress. Refresh before retrying." : "Failed to convert candidate. You can retry safely." });
  }
});

router.post("/candidates/:candidateId/calls", async (req, res) => {
  try {
    const { candidate, job } = await assertCandidateAccess(req, req.params.candidateId);
    if (!candidate) return res.status(404).json({ success: false, message: "Candidate not found" });
    const { callDate, callTime, status, outcome = "Other", notes = "", nextFollowUpDate, nextFollowUpTime, scheduleFollowUp, followUpType = "Call", followUpRemarks } = req.body;
    if (!callDate || !callTime || !status) return res.status(400).json({ success: false, message: "Call date, time and status are required" });

    const call = await CallLog.create({
      candidateId: candidate._id,
      requirementId: job._id,
      recruiterId: req.user._id,
      callDate,
      callTime,
      status,
      outcome,
      notes,
      nextFollowUpDate,
      nextFollowUpTime,
    });
    await Communication.create({
      candidateId: candidate._id,
      requirementId: job._id,
      recruiterId: req.user._id,
      channel: "CALL",
      recipient: getCandidateField(candidate, ["phoneNumber", "Phone", "phone", "Mobile", "mobile"]) || "N/A",
      body: notes || `${status}${outcome ? ` - ${outcome}` : ""}`,
      status: "sent",
      sentAt: new Date(),
    });
    let followUp = null;
    if (scheduleFollowUp && nextFollowUpDate && nextFollowUpTime) {
      followUp = await FollowUp.create({
        candidateId: candidate._id,
        requirementId: job._id,
        recruiterId: req.user._id,
        type: followUpType,
        dueDate: nextFollowUpDate,
        dueTime: nextFollowUpTime,
        notes: followUpRemarks !== undefined ? String(followUpRemarks).trim() : notes || `Follow-up after call status: ${status}`,
      });
    }
    logActivity(req.user._id, "created", "candidate-call", `Call logged: ${status}`, candidate._id, "SourceCandidate", {
      actionType: status === "No Answer" ? "no_answer" : "call",
      candidateId: candidate._id,
      jobId: job._id,
      performedByRole: req.user.designation,
      metadata: { sourceCandidateId: candidate._id, callStatus: status, outcome, notes, followUpId: followUp?._id },
    });
    res.status(201).json({ success: true, call, followUp });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to log call" });
  }
});

router.get("/candidates/:candidateId/calls", async (req, res) => {
  const { candidate } = await assertCandidateAccess(req, req.params.candidateId);
  if (!candidate) return res.status(404).json({ success: false, message: "Candidate not found" });
  const calls = await CallLog.find({ candidateId: candidate._id }).sort({ createdAt: -1 }).lean();
  res.json({ success: true, calls });
});

router.post("/candidates/:candidateId/follow-ups", async (req, res) => {
  try {
    const { candidate, job } = await assertCandidateAccess(req, req.params.candidateId);
    if (!candidate) return res.status(404).json({ success: false, message: "Candidate not found" });
    const { type, dueDate, dueTime, notes = "" } = req.body;
    if (!type || !dueDate || !dueTime) return res.status(400).json({ success: false, message: "Follow-up type, due date and due time are required" });
    const due = new Date(dueDate);
    if (Number.isNaN(due.getTime())) return res.status(400).json({ success: false, message: "Invalid follow-up date" });
    const followUp = await FollowUp.create({ candidateId: candidate._id, requirementId: job._id, recruiterId: req.user._id, type, dueDate: due, dueTime, notes });
    logActivity(req.user._id, "created", "candidate-follow-up", `Follow-up created: ${type}`, candidate._id, "SourceCandidate", {
      actionType: "follow_up_created",
      candidateId: candidate._id,
      jobId: job._id,
      performedByRole: req.user.designation,
      metadata: { type, dueDate, dueTime, notes, sourceCandidateId: candidate._id },
    });
    res.status(201).json({ success: true, followUp });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to create follow-up" });
  }
});

router.get("/candidates/:candidateId/follow-ups", async (req, res) => {
  const { candidate } = await assertCandidateAccess(req, req.params.candidateId);
  if (!candidate) return res.status(404).json({ success: false, message: "Candidate not found" });
  const followUps = await FollowUp.find({ candidateId: candidate._id }).sort({ dueDate: 1, dueTime: 1 }).lean();
  res.json({ success: true, followUps: displayDueStatus(followUps) });
});

router.get("/follow-ups", async (req, res) => {
  const { requirementId, status, type } = req.query;
  if (requirementId) {
    const job = await assertJobAccess(req, requirementId);
    if (!job) return res.status(404).json({ success: false, message: "Requirement not found" });
  }
  const filters = {};
  if (requirementId) filters.requirementId = requirementId;
  const {start} = followUpDay();
  if (status === "Pending" || status === "Overdue") {
    filters.status = { $in: ["Pending","Overdue"] };
    filters.dueDate = status === "Pending" ? { $gte:start } : { $lt:start };
  } else if (status && status !== "all") filters.status = status;
  if (type && type !== "all") filters.type = type;
  const query = scopedQuery(filters, ownerScope(req));
  const followUps = await FollowUp.find(query)
    .populate("candidateId", "name email phoneNumber resumeFileUrl")
    .populate("requirementId", "title")
    .sort({ dueDate: 1, dueTime: 1 })
    .lean();
  res.json({ success: true, followUps: displayDueStatus(followUps) });
});

router.patch("/:followUpId", async (req, res) => {
  try {
    const followUp = await FollowUp.findOne({ _id: req.params.followUpId, ...ownerScope(req) });
    if (!followUp) return res.status(404).json({ success: false, message: "Follow-up not found" });
    if (followUp.status === "Completed" && req.body.status === "Completed") {
      return res.status(400).json({ success: false, message: "Follow-up is already completed" });
    }
    ["type", "dueDate", "dueTime", "notes", "status"].forEach((field) => {
      if (req.body[field] !== undefined) followUp[field] = req.body[field];
    });
    if (req.body.status === "Completed") followUp.completedAt = new Date();
    if (req.body.status === "Pending") followUp.completedAt = undefined;
    await followUp.save();
    logActivity(req.user._id, "updated", "candidate-follow-up", `Follow-up ${followUp.status.toLowerCase()}`, followUp.candidateId, "SourceCandidate", {
      actionType: followUp.status === "Completed" ? "follow_up_completed" : followUp.status === "Cancelled" ? "follow_up_cancelled" : "follow_up_updated",
      candidateId: followUp.candidateId,
      jobId: followUp.requirementId,
      performedByRole: req.user.designation,
      metadata: { type: followUp.type, dueDate: followUp.dueDate, dueTime: followUp.dueTime, notes: followUp.notes },
    });
    res.json({ success: true, followUp });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to update follow-up" });
  }
});

router.get("/candidates/:candidateId/draft-studio", async (req, res) => {
  try {
    const { candidate, job } = await assertCandidateAccess(req, req.params.candidateId);
    if (!candidate) return res.status(404).json({ success: false, message: "Candidate not found" });
    const allDrafts = await Communication.find({
      ...candidateJobScope(req, job._id),
      candidateId: candidate._id,
      channel: req.query.channel === "whatsapp" ? "WHATSAPP" : "EMAIL",
      sequenceId: { $type: "string" },
    }).sort({ createdAt: -1 }).lean();
    const currentSequenceId = allDrafts[0]?.sequenceId || "";
    const drafts = currentSequenceId
      ? allDrafts.filter((draft) => draft.sequenceId === currentSequenceId).sort((a, b) => (a.sequenceStep || 0) - (b.sequenceStep || 0))
      : [];
    const activeDrafts = drafts.filter((draft) => draft.status !== "stopped" || draft.sentAt);
    const sent = activeDrafts.filter((draft) => draft.status === "sent").length;
    const stopped = drafts.some((draft) => draft.status === "stopped" && !draft.sentAt);
    const scheduled = activeDrafts.some((draft) => ["scheduled", "pending"].includes(draft.status) && draft.scheduledAt);
    const reviewed = activeDrafts.length > 0 && activeDrafts.every((draft) => ["reviewed", "sent"].includes(draft.status));
    const sequences = getEmailSequences(job.communicationTemplates || []);
    const chosenName = String(req.query.sequenceName || drafts[0]?.sequenceName || sequences[0]?.name || '');
    const chosen = sequences.find(item => item.name === chosenName) || sequences[0];
    const suppression = await EmailSuppression.findOne({ email: normalizeEmail(getCandidateField(candidate, ['email', 'Email'])) }).lean();
    res.json({
      success: true,
      candidate: buildCandidateSummary(candidate),
      sequence: {
        id: currentSequenceId,
        status: stopped ? "Stopped" : drafts.length > 0 && sent >= drafts.length ? "Completed" : scheduled || sent > 0 ? "Active" : reviewed ? "Ready" : activeDrafts.length ? "Draft" : "Empty",
        sent,
        name: drafts[0]?.sequenceName || '',
        selectedName: chosen?.name || '',
        sequences: sequences.map(item => ({ name: item.name, count: item.templates.length })),
        suppressionReason: suppression?.reason || '',
        drafts: activeDrafts,
        templates: (chosen?.templates || []).map((t, index) => ({ label: t.label, _id: `template-${index}`, subject: renderTemplate(t.subject, templateVariables(candidate, job, req.user)), body: renderTemplate(t.body, templateVariables(candidate, job, req.user)) })),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to load draft studio" });
  }
});

router.post("/candidates/:candidateId/draft-studio/generate", async (req, res) => {
  try {
    if (req.query.channel === "whatsapp") return res.status(400).json({ success: false, message: "WhatsApp uses direct messages, not sequences." });
    const { candidate, job } = await assertCandidateAccess(req, req.params.candidateId);
    if (!candidate) return res.status(404).json({ success: false, message: "Candidate not found" });
    const recipient = getCandidateField(candidate, ["email", "Email"]);
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) return res.status(400).json({ success: false, message: "Invalid candidate email" });
    const existingDraft = await Communication.findOne({
      candidateId: candidate._id,
      requirementId: job._id,
      recruiterId: req.user._id,
      channel: req.query.channel === "whatsapp" ? "WHATSAPP" : "EMAIL",
      sequenceId: { $type: "string" },
      status: { $in: ["generated", "reviewed", "scheduled", "pending", "failed"] },
    }).sort({ createdAt: -1 }).lean();
    if (existingDraft) {
      return res.status(409).json({ success: false, message: "A draft sequence already exists. Clear it before generating a new one." });
    }
    const sequenceId = `ats-${candidate._id}-${Date.now()}`;

    const createdAt = new Date();
    const selected = selectEmailSequence(job.communicationTemplates || [], req.body.sequenceName);
    const drafts = await Communication.insertMany(selected.templates.map((t, step) => ({ step, subject: renderTemplate(t.subject, templateVariables(candidate, job, req.user)), body: renderTemplate(t.body, templateVariables(candidate, job, req.user)) })).map((draft) => ({
      candidateId: candidate._id,
      requirementId: job._id,
      recruiterId: req.user._id,
      channel: req.query.channel === "whatsapp" ? "WHATSAPP" : "EMAIL",
      recipient,
      subject: draft.subject,
      body: draft.body,
      status: "generated",
      sequenceId,
      sequenceName: selected.name,
      sequenceStep: draft.step,
      scheduledAt: scheduleForStep(draft.step, createdAt),
      idempotencyKey: `${sequenceId}-${draft.step}`,
    })));

    logActivity(req.user._id, "generated", "candidate-email-sequence", "Five-email draft studio generated", candidate._id, "SourceCandidate", {
      actionType: "email_sequence_generated",
      candidateId: candidate._id,
      jobId: job._id,
      performedByRole: req.user.designation,
      metadata: { sequenceId },
    });
    res.json({ success: true, sequenceId, drafts });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to generate draft studio emails" });
  }
});

router.patch("/candidates/:candidateId/draft-studio/:draftId", async (req, res) => {
  try {
    const { candidate } = await assertCandidateAccess(req, req.params.candidateId);
    if (!candidate) return res.status(404).json({ success: false, message: "Candidate not found" });
    const draft = await Communication.findOne({
      _id: req.params.draftId,
      candidateId: candidate._id,
      recruiterId: req.user._id,
      channel: req.query.channel === "whatsapp" ? "WHATSAPP" : "EMAIL",
    });
    if (!draft) return res.status(404).json({ success: false, message: "Draft not found" });
    if (['sent', 'scheduled', 'pending', 'stopped'].includes(draft.status)) return res.status(400).json({ success: false, message: "Only unscheduled drafts can be edited" });
    if (req.body.subject !== undefined) draft.subject = String(req.body.subject || "");
    if (req.body.body !== undefined) draft.body = String(req.body.body || "");
    if (req.body.scheduledAt !== undefined) {
      draft.scheduledAt = req.body.scheduledAt ? new Date(req.body.scheduledAt) : undefined;
    }
    if (req.body.reviewed) {
      draft.status = "reviewed";
      draft.reviewedAt = new Date();
    }
    await draft.save();
    res.json({ success: true, draft });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to update draft" });
  }
});

router.post("/candidates/:candidateId/draft-studio/review", async (req, res) => {
  try {
    const { candidate, job } = await assertCandidateAccess(req, req.params.candidateId);
    if (!candidate) return res.status(404).json({ success: false, message: "Candidate not found" });
    const drafts = Array.isArray(req.body.drafts) ? req.body.drafts : [];
    if (drafts.length) {
      for (const item of drafts) {
        if (!item?._id) continue;
        await Communication.updateOne({
          _id: item._id,
          candidateId: candidate._id,
          requirementId: job._id,
          recruiterId: req.user._id,
          channel: req.query.channel === "whatsapp" ? "WHATSAPP" : "EMAIL",
          sequenceId: req.body.sequenceId,
          status: { $in: ["generated", "reviewed"] },
        }, {
          $set: {
            subject: String(item.subject || ""),
            body: String(item.body || ""),
            scheduledAt: item.scheduledAt ? new Date(item.scheduledAt) : undefined,
            status: "reviewed",
            reviewedAt: new Date(),
          },
        });
      }
    } else {
      await Communication.updateMany({
        candidateId: candidate._id,
        requirementId: job._id,
        recruiterId: req.user._id,
        channel: req.query.channel === "whatsapp" ? "WHATSAPP" : "EMAIL",
        sequenceId: req.body.sequenceId,
        status: "generated",
      }, { $set: { status: "reviewed", reviewedAt: new Date() } });
    }
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to mark drafts reviewed" });
  }
});

router.post("/candidates/:candidateId/draft-studio/start", teamEmailOnly);

router.post("/candidates/:candidateId/draft-studio/stop", async (req, res) => {
  try {
    if (typeof req.body.sequenceId !== 'string' || !req.body.sequenceId) return res.status(400).json({ message: 'Sequence id is required' });
    const { candidate, job } = await assertCandidateAccess(req, req.params.candidateId);
    if (!candidate) return res.status(404).json({ success: false, message: "Candidate not found" });
    const result = await Communication.updateMany({
      candidateId: candidate._id,
      requirementId: job._id,
      recruiterId: req.user._id,
      channel: req.query.channel === "whatsapp" ? "WHATSAPP" : "EMAIL",
      sequenceId: req.body.sequenceId,
      status: { $in: ["generated", "reviewed", "scheduled", "pending", "failed"] },
    }, { $set: { status: "stopped", stoppedAt: new Date(), stopReason: req.body.reason || "manual_stop" } });
    await EmailEnrollment.deleteOne({ sequenceId: req.body.sequenceId, key: `${req.user._id}:${normalizeEmail(getCandidateField(candidate, ['email', 'Email']))}` });
    logActivity(req.user._id, "stopped", "candidate-email-sequence", "Email sequence stopped", candidate._id, "SourceCandidate", {
      actionType: "email_sequence_stopped",
      candidateId: candidate._id,
      jobId: job._id,
      performedByRole: req.user.designation,
      metadata: { sequenceId: req.body.sequenceId, stopped: result.modifiedCount },
    });
    res.json({ success: true, stopped: result.modifiedCount });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to stop email sequence" });
  }
});

router.delete("/candidates/:candidateId/draft-studio", async (req, res) => {
  try {
    const { candidate, job } = await assertCandidateAccess(req, req.params.candidateId);
    if (!candidate) return res.status(404).json({ success: false, message: "Candidate not found" });
    if (!req.body.sequenceId) return res.status(400).json({ success: false, message: "Sequence id is required" });
    const result = await Communication.deleteMany({
      candidateId: candidate._id,
      requirementId: job._id,
      recruiterId: req.user._id,
      channel: req.query.channel === "whatsapp" ? "WHATSAPP" : "EMAIL",
      sequenceId: req.body.sequenceId,
      status: { $in: ["generated", "reviewed", "scheduled", "pending", "failed", "stopped"] },
    });
    await EmailEnrollment.deleteOne({ sequenceId: req.body.sequenceId, key: `${req.user._id}:${normalizeEmail(getCandidateField(candidate, ['email', 'Email']))}` });
    logActivity(req.user._id, "deleted", "candidate-email-sequence", "Email draft sequence cleared", candidate._id, "SourceCandidate", {
      actionType: "email_sequence_cleared",
      candidateId: candidate._id,
      jobId: job._id,
      performedByRole: req.user.designation,
      metadata: { sequenceId: req.body.sequenceId, deleted: result.deletedCount },
    });
    res.json({ success: true, deleted: result.deletedCount });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to clear email drafts" });
  }
});

router.post("/candidates/:candidateId/email/generate", async (req, res) => {
  const { candidate, job } = await assertCandidateAccess(req, req.params.candidateId);
  if (!candidate) return res.status(404).json({ success: false, message: "Candidate not found" });
  const category = EMAIL_CATEGORIES.includes(req.body.category) ? req.body.category : "Custom";
  const templates = (job.communicationTemplates || []).filter(t => t.channel === "EMAIL").map(t => ({ label: t.label, subject: renderTemplate(t.subject, templateVariables(candidate, job, req.user)), body: renderTemplate(t.body, templateVariables(candidate, job, req.user)) }));
  logActivity(req.user._id, "generated", "candidate-email", `Email templates generated: ${category}`, candidate._id, "SourceCandidate", {
    actionType: "email_generated",
    candidateId: candidate._id,
    jobId: job._id,
    performedByRole: req.user.designation,
    metadata: { category },
  });
  res.json({ success: true, templates });
});

router.post("/candidates/:candidateId/email/send", teamEmailOnly);

router.post("/candidates/:candidateId/whatsapp/generate", async (req, res) => {
  const { candidate, job } = await assertCandidateAccess(req, req.params.candidateId);
  if (!candidate) return res.status(404).json({ success: false, message: "Candidate not found" });
  const category = WHATSAPP_CATEGORIES.includes(req.body.category) ? req.body.category : "Custom";
  const templates = (job.communicationTemplates || []).filter(t => t.channel === "WHATSAPP").slice(0, 5).map(t => ({ label: t.label, subject: renderTemplate(t.subject, templateVariables(candidate, job, req.user)), body: renderTemplate(t.body, templateVariables(candidate, job, req.user)) }));
  logActivity(req.user._id, "generated", "candidate-whatsapp", `WhatsApp templates generated: ${category}`, candidate._id, "SourceCandidate", {
    actionType: "whatsapp_generated",
    candidateId: candidate._id,
    jobId: job._id,
    performedByRole: req.user.designation,
    metadata: { category },
  });
  res.json({ success: true, templates });
});

router.post("/candidates/:candidateId/whatsapp/send", async (req, res) => {
  try {
    const { candidate, job } = await assertCandidateAccess(req, req.params.candidateId);
    if (!candidate) return res.status(404).json({ success: false, message: "Candidate not found" });
    if(candidate.consent==='Do not contact')return res.status(403).json({message:'Candidate declined contact.'})
    const rawRecipient = req.body.recipient || getCandidateField(candidate, ["phoneNumber", "Phone", "phone", "Mobile", "mobile"]);
    const recipient = normalizeWhatsAppPhone(rawRecipient);
    const { body, idempotencyKey } = req.body;
    if (!recipient) return res.status(400).json({ success: false, message: "Candidate phone number is required" });
    if (recipient.length < 11 || recipient.length > 15) {
      return res.status(400).json({ success: false, message: "Enter a valid WhatsApp number with country code" });
    }
    if (!body) return res.status(400).json({ success: false, message: "Message body is required" });
    if (idempotencyKey) {
      const existing = await Communication.findOne({ recruiterId: req.user._id, channel: "WHATSAPP", idempotencyKey });
      if (existing) return res.json({ success: true, communication: existing, duplicate: true });
    }
    const communication = await Communication.create({
      candidateId: candidate._id,
      requirementId: job._id,
      recruiterId: req.user._id,
      channel: "WHATSAPP",
      recipient,
      body,
      status: "pending",
      idempotencyKey,
    });
    try {
      const result = await sendWhatsAppMessage({ to: recipient, body });
      communication.status = "sent";
      communication.providerMessageId = result.messageId;
      communication.sentAt = new Date();
      await communication.save();
      logActivity(req.user._id, "sent", "candidate-whatsapp", "WhatsApp message sent", candidate._id, "SourceCandidate", {
        actionType: "whatsapp_sent",
        candidateId: candidate._id,
        jobId: job._id,
        performedByRole: req.user.designation,
        metadata: { recipient, sourceCandidateId: candidate._id },
      });
      res.json({ success: true, communication });
    } catch (error) {
      communication.status = error.code === "WHATSAPP_PROVIDER_NOT_CONFIGURED" ? "not_configured" : "failed";
      communication.errorMessage = error.message;
      await communication.save();
      res.status(503).json({
        success: false,
        code: error.code || "WHATSAPP_SEND_FAILED",
        message: error.message,
        communication,
        whatsappUrl: buildWhatsAppUrl(recipient, body),
      });
    }
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to send WhatsApp message" });
  }
});

router.get("/candidates/:candidateId/activity", async (req, res) => {
  const { candidate } = await assertCandidateAccess(req, req.params.candidateId);
  if (!candidate) return res.status(404).json({ success: false, message: "Candidate not found" });
  const activities = await ActivityLog.find({
    $or: [{ candidateId: candidate._id }, { targetId: candidate._id, targetModel: "SourceCandidate" }],
  }).populate("userId", "name email designation").sort({ createdAt: -1 }).lean();
  res.json({ success: true, activities });
});

router.get("/templates", async (req, res) => {
  const templates = await CommunicationTemplate.find({ isActive: true }).sort({ type: 1, category: 1, templateName: 1 }).lean();
  res.json({ success: true, templates });
});

module.exports = router;
