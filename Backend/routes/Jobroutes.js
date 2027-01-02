const express = require("express");
const Job = require("../models/Jobs");
const logActivity = require("./logactivity");
const Client = require("../models/Client");
const { getSignedUrl, deleteFile } = require("../config/s3Config");
const jobDescriptionUpload = require("../middleware/jobDescriptionUpload");

const { protect } = require("../middleware/authMiddleware");
const { mergeMentorAssignments } = require("../services/mentorJobAssignments");

const router = express.Router();
const { validateEmailSequences } = require('../services/emailSequences');

// ➕ Create a new job
router.post("/", jobDescriptionUpload.single("jdFile"), async (req, res) => {
  try {
    let jobData = {};
    if (req.body.jobData) {
      try {
        jobData = typeof req.body.jobData === "string" ? JSON.parse(req.body.jobData) : req.body.jobData;
      } catch (e) {
        jobData = { ...req.body };
      }
    } else {
      jobData = { ...req.body };
    }
    delete jobData._id; // <-- remove _id if sent accidentally
    if (jobData.communicationTemplates !== undefined) validateEmailSequences(jobData.communicationTemplates);
    if (Array.isArray(jobData.communicationTemplates) && jobData.communicationTemplates.filter(template => template.channel === "WHATSAPP").length > 5) return res.status(400).json({ success: false, message: "Up to five WhatsApp templates are allowed per requirement" });

    if (req.file) {
      jobData.jdFile = req.file.location || req.file.path;
      jobData.jdFileName = req.file.originalname;
    }

    if (jobData.escalationHours && !require('../services/workflow').validLimits(jobData.escalationHours,true)) return res.status(400).json({message:'Check escalation thresholds.'});
    const newJob = new Job(jobData);
    await newJob.save();

    // Increment client's job count if clientId is provided
    if (newJob.clientId) {
      await Client.findByIdAndUpdate(newJob.clientId, {
        $inc: { jobCount: 1 }
      });
    }

    logActivity(
      jobData.CreatedBy, // userId
      "created", // action
      "job", // module
      `Created job ${newJob.title}`, // description
      newJob._id, // targetId
      "Job" // targetModel
    );

    const jobObj = newJob.toObject({ flattenMaps: true });
    if (jobObj.jdFile) {
      jobObj.jdFile = getSignedUrl(jobObj.jdFile);
    }

    res.status(201).json({ success: true, job: jobObj });
  } catch (error) {
    console.error("Error creating job:", error);
    res.status(error.status || 500).json({
      success: false,
      message: error.message || "Failed to create job. Please check all required fields.",
    });
  }
});

const User = require("../models/Users"); // Ensure User model is imported
const Candidate = require("../models/CandidatesByJob");
const { candidateTabStatus } = require("../utils/candidateTabStatus");

// 📋 Get all jobs with Pagination & Filtering
router.get("/admin-overview", protect, async (req, res) => {
  if (req.user.designation !== "Admin") return res.sendStatus(403);
  const {from,to}=req.query;
  const start=from ? new Date(from) : null, end=to ? new Date(to) : null;
  if ((start && isNaN(start.getTime())) || (end && isNaN(end.getTime()))) return res.sendStatus(400);
  try {
    res.json(await require("../services/adminOverview").overview(Job,Candidate,start,end));
  } catch (error) {
    console.error("Dashboard summary failed",error.message);
    res.status(500).json({message:"Unable to load dashboard totals."});
  }
});

router.get("/", protect, async (req, res) => {
  try {
    const { page, limit, search, status } = req.query;
    const userId = String(req.user._id);
    const role = req.user.designation;
    if (role === "Mentor") await require("../services/teamScope")(req);

    console.log("🔍 Jobs Request:", { page, limit, search, status, userId, role });

    // If no pagination params, use existing logic (backward compatibility)
    if (!page || !limit) {
      if (["filters", "report"].includes(req.query.view)) {
        const jobs = await Job.find(req.jobs || {})
          .select("title status clientId CreatedBy assignedRecruiters assignedMentors leadRecruiter stages.name createdAt noOfPositions")
          .populate("clientId", "companyName")
          .sort({createdAt:-1}).lean();
        return res.json({success:true,jobs});
      }
      const jobs = await Job.find(req.jobs || {})
        .populate("assignedRecruiters", "name email")
        .populate("assignedMentors", "name email")
        .populate("leadRecruiter", "name email")
      .populate("mentorAssignments.$*.mentorId", "name email")
      .populate("mentorAssignments.$*.leadRecruiter", "name email")
      .populate("mentorAssignments.$*.assignedRecruiters", "name email")
        .populate("CreatedBy", "name email")
        .populate("clientId", "companyName websiteUrl industry linkedinUrl companyInfo pocs logo")
        .sort({ createdAt: -1 });
      const jobsWithSignedLogos = jobs.map(job => {
        const jobObj = job.toObject({ flattenMaps: true });
        if (jobObj.clientId && jobObj.clientId.logo) {
          jobObj.clientId.logo = getSignedUrl(jobObj.clientId.logo);
        }
        if (jobObj.jdFile) {
          jobObj.jdFile = getSignedUrl(jobObj.jdFile);
        }
        return jobObj;
      });
      return res.json({ success: true, jobs: jobsWithSignedLogos });
    }

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;

    // Build Query
    let andConditions = [];

    // 1️⃣ Status Filter
    if (status && status !== "all") {
      andConditions.push({ status });
    }

    // 2️⃣ Search Filter (Title, Dept, Location names)
    if (search) {
      const searchRegex = new RegExp(search, "i");
      andConditions.push({
        $or: [
          { title: searchRegex },
          { department: searchRegex },
          { employmentType: searchRegex },
          { "location.name": searchRegex }
        ]
      });
    }

    // 3️⃣ Client Search Filter
    if (req.query.clientSearch) {
      const clientSearchRegex = new RegExp(req.query.clientSearch, "i");
      const matchedClients = await Client.find({ companyName: clientSearchRegex }).select("_id");
      const matchedClientIds = matchedClients.map(c => c._id);
      andConditions.push({ clientId: { $in: matchedClientIds } });
    }

    // 4️⃣ Role-Based Filtering
    if (req.query.createdBy && req.query.createdBy !== "all") {
      andConditions.push({ CreatedBy: req.query.createdBy });
    }

    if (req.query.assignedTo && req.query.assignedTo !== "all") {
      andConditions.push({
        $or: [
          { assignedRecruiters: req.query.assignedTo },
          { assignedMentors: req.query.assignedTo }
        ]
      });
    }

    if (role) {
      const userRole = role.toLowerCase();

      if (userRole === "admin") {
        // Admin sees all - no extra filter
      }
      else if (userRole === "mentor") {
        andConditions.push(req.jobs);
      }
      else if (userRole === "manager") {
        // Manager strictly sees jobs CREATED BY or ASSIGNED TO Manager + Mentors (direct reportees)
        // OR ASSIGNED TO any of their entire team (Mentors + Recruiters) via assignedRecruiters
        if (userId) {
          const directMentors = await User.find({ 
            designation: "Mentor",
            $or: [
              { reporter: userId },
              { secondary_managers: userId }
            ]
          }).select("_id");
          const mentorIds = directMentors.map(u => u._id);
          const mentorAllowedIds = [userId, ...mentorIds];

          // Sub-reportees for recruiters
          const subReportees = await User.find({
            $or: [
              { reporter: { $in: mentorAllowedIds } },
              { secondary_managers: { $in: mentorAllowedIds } }
            ]
          }).select("_id");
          const allReporteeIds = [...new Set([...mentorAllowedIds, ...subReportees.map(u => u._id)])];

          andConditions.push({
            $or: [
              { CreatedBy: { $in: allReporteeIds } },
              { assignedMentors: { $in: mentorAllowedIds } },
              { assignedRecruiters: { $in: allReporteeIds } }
            ]
          });
        }
      }
    }

    const query = andConditions.length > 0 ? { $and: andConditions } : {};

    const [jobs, totalJobs, summary] = await Promise.all([
      Job.find(query)
        .sort({ createdAt: -1 })
        .populate("assignedRecruiters", "name email")
        .populate("assignedMentors", "name email")
        .populate("leadRecruiter", "name email")
        .populate("mentorAssignments.$*.mentorId", "name email")
        .populate("mentorAssignments.$*.leadRecruiter", "name email")
        .populate("mentorAssignments.$*.assignedRecruiters", "name email")
        .populate("CreatedBy", "name email")
        .populate("clientId", "companyName websiteUrl industry linkedinUrl companyInfo pocs logo")
        .skip(skip)
        .limit(limitNum)
        .lean(),
      Job.countDocuments(query),
      require('../utils/requirementStats')(Job, Candidate, query),
    ]);

    // 📊 AGGREGATE STATS (New & Shortlisted Counts)
    const jobIds = jobs.map(job => job._id);

    const stats = await Candidate.aggregate([
      { $match: { jobId: { $in: jobIds } } },
      {
        $group: {
          _id: "$jobId",
          newCount: {
            $sum: { $cond: [{ $eq: ["$status", "New"] }, 1, 0] }
          },
          shortlistedCount: {
            $sum: { $cond: [{ $eq: ["$status", "Shortlisted"] }, 1, 0] }
          },
          profileSharedCount: {
            $sum: { $cond: [{ $eq: [candidateTabStatus, "Profile Shared"] }, 1, 0] }
          },
          interviewedCount: {
            $sum: { $cond: [{ $eq: [candidateTabStatus, "Interviewed"] }, 1, 0] }
          },
          selectedCount: {
            $sum: { $cond: [{ $eq: ["$status", "Selected"] }, 1, 0] }
          },
          joinedCount: {
            $sum: { $cond: [{ $eq: ["$status", "Joined"] }, 1, 0] }
          },
          totalCount: { $sum: 1 }
        }
      }
    ]);

    // Map stats to jobs
    const jobsWithStats = jobs.map(job => {
      const stat = stats.find(s => s._id.toString() === job._id.toString());
      const jobObj = {
        ...job,
        newResponses: stat ? stat.newCount : 0,
        shortlisted: stat ? stat.shortlistedCount : 0,
        profileShared: stat ? stat.profileSharedCount : 0,
        interviewed: stat ? stat.interviewedCount : 0,
        selected: stat ? stat.selectedCount : 0,
        joined: stat ? stat.joinedCount : 0,
        candidateCount: stat ? stat.totalCount : (job.candidateCount || 0)
      };
      
      if (jobObj.clientId && jobObj.clientId.logo) {
        jobObj.clientId.logo = getSignedUrl(jobObj.clientId.logo);
      }
      if (jobObj.jdFile) {
        jobObj.jdFile = getSignedUrl(jobObj.jdFile);
      }
      
      return jobObj;
    });

    res.json({
      success: true,
      jobs: jobsWithStats,
      stats: summary,
      totalJobs,
      totalPages: Math.ceil(totalJobs / limitNum),
      currentPage: pageNum
    });

  } catch (error) {
    console.error("Error fetching jobs:", error);
    res.status(500).json({ success: false, message: "Failed to fetch jobs" });
  }
});

// 📋 Get all jobs created by a specific user (CreatedBy)
router.get("/createdby/:userId", async (req, res) => {
  try {
    const { userId } = req.params;

    const jobs = await Job.find({ CreatedBy: userId })
      .populate("assignedRecruiters", "name email")
      .populate("assignedMentors", "name email")
      .populate("leadRecruiter", "name email")
      .populate("mentorAssignments.$*.mentorId", "name email")
      .populate("mentorAssignments.$*.leadRecruiter", "name email")
      .populate("mentorAssignments.$*.assignedRecruiters", "name email")
      .populate("CreatedBy", "name email")
      .populate("clientId", "companyName websiteUrl industry linkedinUrl companyInfo pocs logo")
      .sort({ createdAt: -1 });

    if (!jobs.length) {
      return res.status(404).json({
        success: false,
        message: "No jobs found for this user",
      });
    }

    const jobsWithSignedLogos = jobs.map(job => {
      const jobObj = job.toObject({ flattenMaps: true });
      if (jobObj.clientId && jobObj.clientId.logo) {
        jobObj.clientId.logo = getSignedUrl(jobObj.clientId.logo);
      }
      if (jobObj.jdFile) {
        jobObj.jdFile = getSignedUrl(jobObj.jdFile);
      }
      return jobObj;
    });

    res.json({ success: true, jobs: jobsWithSignedLogos });
  } catch (error) {
    console.error("Error fetching jobs by creator:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch jobs by CreatedBy",
    });
  }
});

router.get("/my-requirements", protect, async (req, res) => {
  if (req.user.designation !== "Recruiter") {
    return res.status(403).json({ success: false, message: "This view is for recruiters." });
  }

  try {
    const recruiterId = req.user._id;
    const exactText = value => typeof value === "string" ? value.trim().slice(0, 100) : "";
    const literalSearch = value => new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const page = Math.max(1, Math.min(100000, Number.parseInt(req.query.page, 10) || 1));
    const limit = Math.max(1, Math.min(50, Number.parseInt(req.query.limit, 10) || 10));
    const search = exactText(req.query.search);
    const clientSearch = exactText(req.query.clientSearch);
    const query = { assignedRecruiters: recruiterId };

    if (["Open", "Closed", "On Hold"].includes(req.query.status)) query.status = req.query.status;
    if (search) {
      const pattern = literalSearch(search);
      query.$or = [{ title: pattern }, { department: pattern }, { "location.name": pattern }];
    }
    if (clientSearch) {
      const clients = await Client.find({ companyName: literalSearch(clientSearch) }).distinct("_id");
      query.clientId = { $in: clients };
    }

    const [jobs, totalJobs, summary] = await Promise.all([
      Job.find(query)
        .select("title description department location industry requirements employmentType noOfPositions status keySkills salary experience screeningQuestions screeningRules priority closureDate screeningGuidelines stages candidateFields jdFile jdFileName clientId createdAt")
        .populate("clientId", "companyName logo websiteUrl")
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit).limit(limit).lean(),
      Job.countDocuments(query),
      require('../utils/requirementStats')(Job, Candidate, query),
    ]);

    const counts = await Candidate.aggregate([
        { $match: { createdBy: recruiterId, jobId: { $in: jobs.map(job => job._id) } } },
        { $group: { _id: { jobId: "$jobId", status: candidateTabStatus }, count: { $sum: 1 } } },
    ]);
    const countsByJob = new Map();
    for (const entry of counts) {
      const jobId = String(entry._id.jobId);
      const bucket = countsByJob.get(jobId) || new Map();
      bucket.set(entry._id.status, entry.count);
      countsByJob.set(jobId, bucket);
    }
    const scopedJobs = jobs.map(job => {
      const bucket = countsByJob.get(String(job._id)) || new Map();
      return {
        ...job,
        clientId: job.clientId?.logo ? { ...job.clientId, logo: getSignedUrl(job.clientId.logo) } : job.clientId,
        jdFile: job.jdFile ? getSignedUrl(job.jdFile) : undefined,
        candidateCount: [...bucket.values()].reduce((sum, count) => sum + count, 0),
        newResponses: bucket.get("New") || 0,
        shortlisted: bucket.get("Shortlisted") || 0,
        profileShared: bucket.get("Profile Shared") || 0,
        interviewed: bucket.get("Interviewed") || 0,
        selected: bucket.get("Selected") || 0,
        joined: bucket.get("Joined") || 0,
      };
    });
    return res.json({
      success: true,
      jobs: scopedJobs,
      totalJobs,
      totalPages: Math.ceil(totalJobs / limit),
      stats: summary,
    });
  } catch (error) {
    console.error("Error fetching recruiter requirements:", error.message);
    return res.status(500).json({ success: false, message: "Failed to load your requirements." });
  }
});

// 🎯 Get jobs assigned to a specific recruiter
router.get("/assigned/:recruiterId", async (req, res) => {
  try {
    const { recruiterId } = req.params;
    const { page, limit, search, status } = req.query;

    console.log("🔍 Assigned Jobs Request:", { recruiterId, page, limit, search, status });

    const query = { assignedRecruiters: recruiterId };

    // 1️⃣ Status Filter
    if (status && status !== "all" && status !== "All") {
      query.status = status;
    }

    // 2️⃣ Search Filter (Title, Dept)
    if (search) {
      const searchRegex = new RegExp(search, "i");
      query.$or = [
        { title: searchRegex },
        { department: searchRegex }
      ];
    }

    // 3️⃣ Client Search Filter
    if (req.query.clientSearch) {
      const clientSearchRegex = new RegExp(req.query.clientSearch, "i");
      const matchedClients = await Client.find({ companyName: clientSearchRegex }).select("_id");
      const matchedClientIds = matchedClients.map(c => c._id);

      if (query.$or) {
        query = {
          $and: [
            { $or: query.$or },
            { clientId: { $in: matchedClientIds } }
          ],
          ...Object.fromEntries(Object.entries(query).filter(([key]) => key !== '$or'))
        };
      } else {
        query.clientId = { $in: matchedClientIds };
      }
    }

    // Backward compatibility: If no pagination, return all
    if (!page || !limit) {
      const jobs = await Job.find(query)
        .populate("assignedRecruiters", "name email")
        .populate("assignedMentors", "name email")
        .populate("leadRecruiter", "name email")
      .populate("mentorAssignments.$*.mentorId", "name email")
      .populate("mentorAssignments.$*.leadRecruiter", "name email")
      .populate("mentorAssignments.$*.assignedRecruiters", "name email")
        .populate("CreatedBy", "name email")
        .populate("clientId", "companyName websiteUrl industry linkedinUrl companyInfo pocs logo")
        .sort({ createdAt: -1 });
      const jobsWithSignedLogos = jobs.map(job => {
        const jobObj = job.toObject({ flattenMaps: true });
        if (jobObj.clientId && jobObj.clientId.logo) {
          jobObj.clientId.logo = getSignedUrl(jobObj.clientId.logo);
        }
        if (jobObj.jdFile) {
          jobObj.jdFile = getSignedUrl(jobObj.jdFile);
        }
        return jobObj;
      });
      return res.json({ success: true, jobs: jobsWithSignedLogos });
    }

    const pageNum = parseInt(page) || 1;
    const limitNum = parseInt(limit) || 10;
    const skip = (pageNum - 1) * limitNum;

    const jobs = await Job.find(query)
      .populate("assignedRecruiters", "name email")
      .populate("assignedMentors", "name email")
      .populate("leadRecruiter", "name email")
      .populate("mentorAssignments.$*.mentorId", "name email")
      .populate("mentorAssignments.$*.leadRecruiter", "name email")
      .populate("mentorAssignments.$*.assignedRecruiters", "name email")
      .populate("CreatedBy", "name email")
      .populate("clientId", "companyName websiteUrl industry linkedinUrl companyInfo pocs logo")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum);

    const totalJobs = await Job.countDocuments(query);

    const jobsWithSignedLogos = jobs.map(job => {
      const jobObj = job.toObject({ flattenMaps: true });
      if (jobObj.clientId && jobObj.clientId.logo) {
        jobObj.clientId.logo = getSignedUrl(jobObj.clientId.logo);
      }
      if (jobObj.jdFile) {
        jobObj.jdFile = getSignedUrl(jobObj.jdFile);
      }
      return jobObj;
    });

    res.json({
      success: true,
      jobs: jobsWithSignedLogos,
      totalJobs,
      totalPages: Math.ceil(totalJobs / limitNum),
      currentPage: pageNum
    });

  } catch (error) {
    console.error("Error fetching assigned jobs:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch assigned jobs",
    });
  }
});

// 🧾 Get Single Job
router.get("/:id", async (req, res) => {
  try {
    const job = await Job.findById(req.params.id)
      .populate("assignedRecruiters", "name email")
      .populate("assignedMentors", "name email")
      .populate("leadRecruiter", "name email")
      .populate("mentorAssignments.$*.mentorId", "name email")
      .populate("mentorAssignments.$*.leadRecruiter", "name email")
      .populate("mentorAssignments.$*.assignedRecruiters", "name email")
      .populate("clientId", "companyName websiteUrl industry linkedinUrl companyInfo pocs logo")

    if (!job)
      return res.status(404).json({ success: false, message: "Job not found" });

    const jobObj = job.toObject({ flattenMaps: true });
    if (jobObj.clientId && jobObj.clientId.logo) {
      jobObj.clientId.logo = getSignedUrl(jobObj.clientId.logo);
    }
    if (jobObj.jdFile) {
      jobObj.jdFile = getSignedUrl(jobObj.jdFile);
    }

    res.json({ success: true, job: jobObj });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to fetch job" });
  }
});

// ✏️ Update a job
router.put("/:id", protect, jobDescriptionUpload.single("jdFile"), async (req, res) => {
  try {
    let updateData = {};
    if (req.body.jobData) {
      try {
        updateData = typeof req.body.jobData === "string" ? JSON.parse(req.body.jobData) : req.body.jobData;
      } catch (e) {
        updateData = { ...req.body };
      }
    } else {
      updateData = { ...req.body };
    }

    if (Array.isArray(updateData.communicationTemplates) && updateData.communicationTemplates.filter(template => template.channel === "WHATSAPP").length > 5) return res.status(400).json({ success: false, message: "Up to five WhatsApp templates are allowed per requirement" });

    if (updateData.communicationTemplates !== undefined) validateEmailSequences(updateData.communicationTemplates);
    if (updateData.escalationHours && !require('../services/workflow').validLimits(updateData.escalationHours,true)) return res.status(400).json({message:'Check escalation thresholds.'});
    const oldJob = await Job.findById(req.params.id);
    if (!oldJob) {
      return res.status(404).json({ success: false, message: "Job not found" });
    }

    if (!req.user || req.user.isDisabled) return res.status(403).json({ success: false, message: "Not allowed" });
    const isMentorAssignment = req.user.designation === "Mentor" && (updateData.assignedRecruiters !== undefined || updateData.leadRecruiter !== undefined);
    const leads = req.user.designation === "Mentor" && req.user.teamId
      ? (await User.distinct("_id",{teamId:req.user.teamId,designation:"Mentor"})).map(String) : [String(req.user._id)];
    if (req.user.designation === "Mentor" && ![...(oldJob.assignedMentors || []),oldJob.CreatedBy].some(id => leads.includes(String(id)))) {
      return res.status(403).json({ success: false, message: "You are not assigned to this requirement" });
    }
    if(Array.isArray(updateData.screeningQuestions) && oldJob.screeningQuestions?.length && JSON.stringify(oldJob.screeningQuestions)!==JSON.stringify(updateData.screeningQuestions)){
      const pairs=oldJob.screeningQuestions.map((q,i)=>({question:{$literal:q},answer:{$ifNull:['$dynamicFields.question_'+i,'']}}));
      await require('../models/CandidatesByJob').collection.updateMany({jobId:oldJob._id,'screening.0':{$exists:false}},[{$set:{screening:pairs}}]);
    }
    updateData.UpdatedBy = req.user._id;
    delete updateData.mentorAssignments;
    delete updateData.__v;
    delete updateData._id;
    let mentorTeam = [];
    if (isMentorAssignment) {
      mentorTeam = await User.find({ designation: "Recruiter", isDisabled: { $ne: true }, $or: [{ reporter: req.user._id }, { secondary_managers: req.user._id }] }).select("_id").lean();
    }

    if (req.file) {
      if (oldJob.jdFile) {
        await deleteFile(oldJob.jdFile);
      }
      updateData.jdFile = req.file.location || req.file.path;
      updateData.jdFileName = req.file.originalname;
    } else if (req.body.removeJdFile === "true" || updateData.removeJdFile) {
      if (oldJob.jdFile) {
        await deleteFile(oldJob.jdFile);
      }
      updateData.jdFile = null;
      updateData.jdFileName = null;
    }

    let savedJob;
    if (isMentorAssignment) {
      for (let attempt = 0; attempt < 5 && !savedJob; attempt++) {
        const current = await Job.findById(req.params.id).lean();
        if (!current) return res.status(404).json({ success: false, message: "Job not found" });
        const assignmentOwner = req.user.teamRole === "Coordinator"
          ? await User.findOne({teamId:req.user.teamId,teamRole:"Mentor"}).select("_id").lean()
          : req.user;
        const assignments = mergeMentorAssignments(current, updateData, assignmentOwner._id, mentorTeam.map(member => member._id));
        savedJob = await Job.findOneAndUpdate({ _id: current._id, __v: current.__v ?? { $exists: false } }, { $set: { ...updateData, ...assignments }, $inc: { __v: 1 } }, { new: true, runValidators: true });
      }
      if (!savedJob) return res.status(409).json({ success: false, message: "Assignments changed while saving. Please try again." });
    } else {
      if (req.user.designation === "Mentor") delete updateData.assignedMentors;
      savedJob = await Job.findByIdAndUpdate(req.params.id, { $set: updateData, $inc: { __v: 1 } }, { new: true });
    }
    const changed=['title','salary','location','experience','description','status','noOfPositions','assignedRecruiters','assignedMentors'].filter(k=>JSON.stringify(oldJob[k])!==JSON.stringify(savedJob[k]))
    if(changed.length){
      const note=changed.map(k=>k==='description'?'Job description updated':k+' · '+JSON.stringify(oldJob[k])+' → '+JSON.stringify(savedJob[k])).join('\n').slice(0,3000)
      await require('./Delivery').Log.create({kind:'job',subject:String(savedJob._id),action:'Requirement updated',by:String(req.user._id),actor:req.user.name,note})
    }
    const updatedJob = await Job.findById(savedJob._id)
      .populate("assignedRecruiters", "name email")
      .populate("assignedMentors", "name email")
      .populate("leadRecruiter", "name email")
      .populate("mentorAssignments.$*.mentorId", "name email")
      .populate("mentorAssignments.$*.leadRecruiter", "name email")
      .populate("mentorAssignments.$*.assignedRecruiters", "name email")
      .populate("CreatedBy", "name email")
      .populate("clientId", "companyName websiteUrl industry linkedinUrl companyInfo pocs logo");

    // Handle Client Job Count Update
    if (updateData.clientId && updateData.clientId !== (oldJob.clientId?.toString())) {
      // Decrement count for old client
      if (oldJob.clientId) {
        await Client.findByIdAndUpdate(oldJob.clientId, {
          $inc: { jobCount: -1 }
        });
      }
      // Increment count for new client
      await Client.findByIdAndUpdate(updateData.clientId, {
        $inc: { jobCount: 1 }
      });
    } else if (updateData.clientId === "" && oldJob.clientId) {
      // If client is removed
      await Client.findByIdAndUpdate(oldJob.clientId, {
        $inc: { jobCount: -1 }
      });
    }

    logActivity(
      updateData.UpdatedBy, // userId (you must send updatedBy from frontend)
      "updated", // action
      "job", // module
      `Updated job ${updatedJob.title}`, // description
      updatedJob._id, // targetId
      "Job" // targetModel
    );

    const jobObj = updatedJob.toObject({ flattenMaps: true });
    if (jobObj.clientId && jobObj.clientId.logo) {
      jobObj.clientId.logo = getSignedUrl(jobObj.clientId.logo);
    }
    if (jobObj.jdFile) {
      jobObj.jdFile = getSignedUrl(jobObj.jdFile);
    }
    
    res.json({ success: true, job: jobObj });
  } catch (error) {
    console.error("Error updating job:", error);
    if (error.name === "ValidationError") return res.status(400).json({ success: false, message: Object.values(error.errors).map(detail => detail.message).join("; ") });
    res.status(error.status || 500).json({ success: false, message: error.status ? error.message : "Failed to update job" });
  }
});

// ❌ Delete a job
router.delete("/:id/:role", protect, async (req, res) => {
  try {
    if(req.user.designation!=='Admin')return res.status(403).json({message:'Admin access required.'})
    const recovery=require('../services/recovery')
    const jobToDelete = await Job.findById(req.params.id);
    if(!jobToDelete)return res.status(404).json({message:'Requirement unavailable'})
    const job=jobToDelete._id
    if(await require('../models/CandidatesByJob').exists({jobId:job})||await recovery.vault('candidate').findOne({job})||await require('../models/SourcedCandidate').exists({requirementId:job})||await recovery.vault('source').findOne({job}))return res.status(409).json({message:'This requirement has active or recoverable records. Close it instead.'})
    if (jobToDelete && jobToDelete.jdFile) {
      await deleteFile(jobToDelete.jdFile);
    }
    await Job.findByIdAndDelete(req.params.id);
    logActivity(
      req.params.role, // userId (role param actually contains userId)
      "deleted", // action
      "job", // module
      `Deleted job`, // description
      req.params.id, // targetId
      "Job" // targetModel
    );
    res.json({ success: true, message: "Job deleted" });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to delete job" });
  }
});

module.exports = router;
