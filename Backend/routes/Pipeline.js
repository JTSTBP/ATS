const router = require("express").Router();
const mongoose = require("mongoose");
const Candidate = require("../models/CandidatesByJob");
const Job = require("../models/Jobs");
const User = require("../models/Users");
const { protect } = require("../middleware/authMiddleware");
const { candidateListTabStatus } = require("../utils/candidateTabStatus");
const {
  hours,
  closed,
  stage,
  options,
  answersFor,
  moveBody,
} = require("../services/pipelineRules");
const { updateCandidateStatus } = require("./CandidatesByJobroutes");
const Template = mongoose.model(
  "PipelineTemplate",
  new mongoose.Schema(
    {
      owner: mongoose.Schema.Types.ObjectId,
      name: String,
      questions: [String],
      rules: [Object],
      guide: [String],
    },
    { timestamps: true },
  ),
);
const id = (x) => typeof x === "string" && /^[0-9a-f]{24}$/i.test(x);
const fail = (res, message, code = 400) => res.status(code).json({ message });
const route = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    console.error("Pipeline error", e.message);
    if (!res.headersSent)
      fail(res, "Unable to load or save the pipeline. Please retry.", 500);
  }
};
const interviews=require("./Interviews");
interviews.publicRoutes(router);
router.use(protect, async (req, res, next) => {
  const u = req.user;
  if (
    !u ||
    u.isDisabled ||
    !["Admin", "Manager", "Mentor", "Recruiter"].includes(u.designation)
  )
    return fail(res, "Access denied", 403);
  try {
    await require("../services/teamScope")(req)
    next();
  } catch {
    fail(res, "Could not check team access", 500);
  }
});
const {
  report,
  calendar,
  Settings,
  roleLevel,
} = require("../services/workflowReport");
const {
  validCalendar,
  level,
  missing,
  rules,

} = require("../services/workflow");
interviews.routes(router);
require("./Delivery").install(router,route);
const timing = [
  {
    $set: {
      label: candidateListTabStatus,
      since: {
        $ifNull: [
          "$pipelineStageAt",
          {
            $ifNull: [
              { $arrayElemAt: ["$statusHistory.timestamp", -1] },
              "$createdAt",
            ],
          },
        ],
      },
    },
  },
];
router.get(
  "/alerts",
  route(async (req, res) => {
    if (req.query.retry === "1") await require("../config/sourcingModel").retry();
    const [{ alerts, sourcingUnavailable },interviewRows,due] = await Promise.all([report(req, "alerts"), interviews.rows(req,true),require("./Delivery").overview(req,true)]);
    const counts = {};
    if(due.length)counts["Work planner"]=due.length;
    const reminders=interviewRows.filter(r=>r.alert);
    for (const r of reminders) {
      const key="Interview · "+r.task;
      counts[key]=(counts[key]||0)+1;
    }
    for (const a of alerts) counts[a.task] = (counts[a.task] || 0) + 1;
    // Compare individual events, even if one task replaces another at the same count.
    // Only return opaque fingerprints to opted-in clients, never planner text.
    const desktop = req.query.desktop === '1';
    const events = [];
    if (desktop) {
      const {createHash} = require('node:crypto');
      const add = (category, ...parts) => {
        const key = createHash('sha256').update(JSON.stringify([req.user._id,category,...parts])).digest('hex').slice(0,24);
        events.push({category,key});
      };
      for(const a of alerts) add('workflow',a.sourceRecord||a.candidate||a.job,a.task,a.since,a.tier);
      for(const r of reminders) add('interview',r._id,r.task,r.start,r.changed,r.level);
      for(const t of due) add('planner',t.subject,t.ref||t.Task,t.owner,t.Task==='Collect client feedback'?null:t.Due,t.Priority);
      res.set('Cache-Control','private, no-store');
    }
    res.json({
      ...(desktop?{events}:{}),
      counts: Object.entries(counts).map(([_id, count]) => ({ _id, count })),
      sourcingUnavailable,
    });
  }),
);
router.get(
  "/operations",
  route(async (req, res) =>
    res.json(
      await report(req, req.query.mode === "reports" ? "reports" : "dashboard"),
    ),
  ),
);
router.get(
  "/owners",
  route(async (req, res) => {
    if (!req.lead) return res.sendStatus(403);
    res.json(
      await User.find({
        designation: "Recruiter",
        isDisabled: { $ne: true },
        ...(req.scope.createdBy ? { _id: req.scope.createdBy } : {}),
      })
        .select("name")
        .lean(),
    );
  }),
);
router.get(
  "/calendar",
  route(async (req, res) => res.json(await calendar())),
);
router.post(
  "/calendar",
  route(async (req, res) => {
    if (req.user.designation !== "Admin")
      return fail(res, "Admin access required", 403);
    if (!validCalendar(req.body))
      return fail(res, "Check working hours, dates and increasing thresholds.");
    await Settings.findByIdAndUpdate(
      "office",
      { $set: { calendar: req.body } },
      { upsert: true },
    );
    res.sendStatus(204);
  }),
);
router.get(
  "/templates",
  route(async (req, res) => {
    if (!req.lead) return fail(res, "Reviewer access required", 403);
    res.json(
      await Template.find({ owner: req.user._id })
        .sort({ updatedAt: -1 })
        .lean(),
    );
  }),
);
router.post(
  "/templates",
  route(async (req, res) => {
    if (!req.lead) return fail(res, "Reviewer access required", 403);
    const { name, rules, guide } = req.body;
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 80 ||
      !Array.isArray(rules) ||
      !rules.length ||
      rules.length > 30 ||
      rules.some((x) => !x.question?.trim())
    )
      return fail(res, "Enter a name and 1–30 questions");
    await Template.findOneAndUpdate(
      { owner: req.user._id, name: name.trim() },
      { $set: { rules, guide, questions: rules.map((x) => x.question) } },
      { upsert: true },
    );
    res.sendStatus(204);
  }),
);
router.get(
  "/requirement/:job",
  route(async (req, res) => {
    if (!id(req.params.job)) return res.sendStatus(400);
    const job = await Job.findOne({ ...req.jobs, _id: req.params.job })
      .select(
        "title status screeningQuestions screeningRules screeningGuidelines closureDate priority noOfPositions createdAt escalationHours stages " +
          (req.lead ? "+reviewGuide" : ""),
      )
      .lean();
    if (!job) return res.sendStatus(404);
    const counts = await Candidate.aggregate([
      { $match: { jobId: job._id, ...req.scope,pipelineArchivedAt:null } },
      { $group: { _id: candidateListTabStatus, count: { $sum: 1 } } },
    ]);
    res.json({ job, counts, rules: rules(job) });
  }),
);
router.post(
  "/cards",
  route(async (req, res) => {
    const ids = req.body.ids;
    if (!Array.isArray(ids) || ids.length > 200 || !ids.every(id))
      return res.sendStatus(400);
    const jobs = await Job.find(req.jobs)
      .select(
        "screeningQuestions screeningRules escalationHours status assignedRecruiters",
      )
      .lean();
    const map = new Map(jobs.map((j) => [String(j._id), j]));
    const cfg = await calendar(),
      now = new Date();
    const rows = await Candidate.find({
      ...req.scope,
      jobId: { $in: jobs.map((j) => j._id) },
      _id: { $in: ids },
    }).lean();
    const sourceIds = rows.filter((c) => c.sourceCreatedAt).map((c) => c._id);
    const contacts = new Map();
    if (sourceIds.length) {
      const times = await Promise.allSettled([
        require("../models/Communication").aggregate([
          { $match: { candidateId: { $in: sourceIds }, status: "sent" } },
          { $group: { _id: "$candidateId", last: { $max: "$sentAt" } } },
        ]),
        require("../models/CallLog").aggregate([
          { $match: { candidateId: { $in: sourceIds } } },
          { $group: { _id: "$candidateId", last: { $max: "$callDate" } } },
        ]),
      ]);
      for (const t of times)
        if (t.status === "fulfilled")
          for (const r of t.value)
            if (
              r.last &&
              (!contacts.get(String(r._id)) ||
                contacts.get(String(r._id)) < r.last)
            )
              contacts.set(String(r._id), r.last);
    }
    res.json(
      rows.map((c) => {
        const j = map.get(String(c.jobId)),
          since =
            c.pipelineStageAt ||
            c.statusHistory?.at(-1)?.timestamp ||
            c.createdAt;
        const overdue =
          j.status === "Open" &&
          !c.pipelineArchivedAt &&
          c.lineupApproval?.status !== "Rejected" &&
          level(stage(c), since, now, cfg, j.escalationHours) >=
            roleLevel[req.user.designation];
        return {
          _id: c._id,
          jobId: c.jobId,
          name:
            c.dynamicFields?.candidateName ||
            c.dynamicFields?.CandidateName ||
            c.dynamicFields?.Name,
          stage: stage(c),
          since,
          overdue,
          tags: c.pipelineTags,
          archived: !!c.pipelineArchivedAt,
          email: c.dynamicFields?.Email || c.dynamicFields?.email,
          next: c.nextContactAt, interviewDate:c.dynamicFields?.interviewDate,confirmed:!!c.interviewConfirmedAt,
          last:[contacts.get(String(c._id)),...(c.pipelineEvents||[]).filter(e=>e.action?.startsWith('LinkedIn ·')&&e.action!=='LinkedIn · Accepted').map(e=>e.timestamp)].filter(Boolean).sort((a,b)=>b-a)[0],
          missing: missing(j, answersFor(c, j.screeningQuestions)).length,
          questions: j.screeningQuestions?.length || 0,
          moves: options(c, req.user.designation),
          version: c.updatedAt,
        };
      }),
    );
  }),
);
router.get(
  "/jobs",
  route(async (req, res) => {
    const jobs = await Job.find(req.jobs)
      .select(
        "title status screeningQuestions screeningRules escalationHours stages",
      )
      .populate("clientId", "companyName clientName")
      .sort({ createdAt: -1 })
      .lean();
    const cfg = await calendar();
    const hours = Object.fromEntries(
      Object.entries(cfg.limits).map(([key, v]) => [
        key,
        v[roleLevel[req.user.designation] - 1],
      ]),
    );
    res.json({ jobs, hours });
  }),
);
router.get(
  "/",
  route(async (req, res) => {
    const { job, search, tag, owner, view, column } = req.query;
    if (job && !id(job)) return fail(res, "Invalid requirement");
    const jobs = await Job.find({
      ...req.jobs,
      ...(job
        ? { _id: id(job) ? job : null }
        : view === "archived"
          ? {}
          : { status: "Open" }),

    })
      .select("_id")
      .lean();
    const match = {
      ...req.scope,
      jobId: { $in: jobs.map((j) => j._id) },
      pipelineArchivedAt: view === "archived" ? { $ne: null } : null,
    };
    if (id(req.query.focus))
      match._id = new mongoose.Types.ObjectId(req.query.focus);
    if (typeof tag === "string" && tag) match.pipelineTags = tag;
    if (typeof search === "string" && search.trim()) {
      const regex = new RegExp(
        search
          .trim()
          .slice(0, 80)
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        "i",
      );
      match.$or = [
        "candidateName",
        "CandidateName",
        "Name",
        "email",
        "Email",
        "phone",
        "Phone",
      ].map((k) => ({ ["dynamicFields." + k]: regex }));
    }
    const page = Math.max(1, Math.min(100000, parseInt(req.query.page) || 1));
    const [result] = await Candidate.aggregate([
      { $match: match },
      ...timing,
      {
        $project: {
          label: 1,
          since: 1,
          due: 1,
          status: 1,
          interviewStage: 1,
          rejectedBy: 1,
          jobId: 1,
          createdBy: 1,
          pipelineTags: 1,
          pipelineArchivedAt: 1,
          updatedAt: 1,
          lineupApproval: 1,
          name: {
            $ifNull: [
              "$dynamicFields.candidateName",
              {
                $ifNull: [
                  "$dynamicFields.CandidateName",
                  "$dynamicFields.Name",
                ],
              },
            ],
          },
        },
      },
      {
        $facet: {
          owners: [{ $group: { _id: "$createdBy", count: { $sum: 1 } } }],
          counts: [
            ...(id(owner)
              ? [{ $match: { createdBy: new mongoose.Types.ObjectId(owner) } }]
              : []),
            { $group: { _id: "$label", count: { $sum: 1 } } },
          ],
          rows: [
            ...(id(owner)
              ? [{ $match: { createdBy: new mongoose.Types.ObjectId(owner) } }]
              : []),
            ...(typeof column === "string" && column
              ? [{ $match: { label: column } }]
              : []),
            { $sort: { since: -1, _id: 1 } },
            { $skip: (page - 1) * 80 },
            { $limit: 80 },
          ],
        },
      },
    ]);
    await User.populate(result.owners, {
      path: "_id",
      model: User,
      select: "name",
    });
    const cfg = await calendar();
    const details = await Job.find({
      _id: { $in: result.rows.map((r) => r.jobId) },
    })
      .select("escalationHours")
      .lean();
    for (const c of result.rows) {
      c.moves = options(c, req.user.designation);
      const j = details.find((j) => String(j._id) === String(c.jobId));
      c.due =
        level(c.label, c.since, new Date(), cfg, j?.escalationHours) >=
        roleLevel[req.user.designation]
          ? new Date()
          : null;
    }
    res.json(result);
  }),
);
async function visible(req, ids) {
  const jobs = await Job.distinct("_id", req.jobs);
  return Candidate.find({
    ...req.scope,
    jobId: { $in: jobs },
    _id: { $in: ids },
  }).lean();
}
router.get(
  "/:id",
  route(async (req, res) => {
    const [c] = id(req.params.id) ? await visible(req, [req.params.id]) : [];
    if (!c) return fail(res, "Candidate unavailable", 404);
    const job = await Job.findById(c.jobId)
      .select(
        "screeningQuestions screeningRules " + (req.lead ? "+reviewGuide" : ""),
      )
      .lean();
    const events = [
      { action: "Candidate added", timestamp: c.createdAt },
      ...(c.pipelineEvents || []),
    ];
    for (const h of c.statusHistory || [])
      events.push({
        action: [
          ...new Set(
            [h.pipelineLabel || h.status, h.comment, h.rejectionReason].filter(
              Boolean,
            ),
          ),
        ].join(" · "),
        timestamp: h.timestamp,
      });
    if (c.lineupApproval?.reviewedAt)
      events.push({
        action: "Line-up review · " + c.lineupApproval.status,
        timestamp: c.lineupApproval.reviewedAt,
      });
    for (const h of c.interviewStageHistory || [])
      events.push({
        action: [h.stageName, h.status, h.notes].filter(Boolean).join(" · "),
        timestamp: h.timestamp,
      });
    for (const h of c.comments || [])
      events.push({ action: h.text, timestamp: h.timestamp });
    let incomplete = false;
    if (c.sourceCreatedAt) {
      const filter = { candidateId: c._id, requirementId: c.jobId };
      try {
        const [calls, msgs, source] = await Promise.all([
          require("../models/CallLog")
            .find(filter)
            .select("callDate status outcome")
            .lean(),
          require("../models/Communication")
            .find(filter)
            .select("channel status sentAt createdAt replyDetectedAt")
            .lean(),
          require("../models/SourcedCandidate")
            .findOne({ _id: c._id, requirementId: c.jobId })
            .select(
              "linkedinSentAt linkedinAcceptedAt linkedinMessagedAt linkedinFollowedUpAt linkedinFinalFollowUpAt",
            )
            .lean(),
        ]);
        for (const a of calls)
          events.push({ action: "Call · " + a.status, timestamp: a.callDate });
        for (const m of msgs) {
          events.push({
            action: m.channel + " · " + m.status,
            timestamp: m.sentAt || m.createdAt,
          });
          if (m.replyDetectedAt)
            events.push({
              action: "Reply received",
              timestamp: m.replyDetectedAt,
            });
        }
        for (const [key, label] of Object.entries({
          linkedinSentAt: "Request sent",
          linkedinAcceptedAt: "Accepted",
          linkedinMessagedAt: "Message sent",
          linkedinFollowedUpAt: "First follow-up",
          linkedinFinalFollowUpAt: "Final follow-up",
        })) {
          if (source?.[key])
            events.push({
              action: "LinkedIn · " + label,
              timestamp: source[key],
            });
        }
      } catch {
        incomplete = true;
      }
    }
    res.json({
      version: c.updatedAt,
      events: events
        .filter((e) => e.timestamp)
        .sort((a, b) => b.timestamp - a.timestamp),
      incomplete,
      answers: answersFor(c, job.screeningQuestions),
      notes: c.notes,
      guide: job.reviewGuide,
      rules: rules(job),
      profile: {
        name: c.dynamicFields?.candidateName || c.dynamicFields?.CandidateName,
        phone: c.dynamicFields?.Phone || c.dynamicFields?.phone,
        email: c.dynamicFields?.Email || c.dynamicFields?.email,
        source: c.contactSource,
        link: c.linkedinUrl,
      },
    });
  }),
);
router.post(
  "/bulk",
  route(async (req, res) => {
    const { ids, action, tag } = req.body;
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 80 ||
      !ids.every(id) ||
      ![
        "tag",
        "untag",
        "archive",
        "restore",
        "screen",
        "confirm",
        "assign",
        "follow",
        "done",
      ].includes(action)
    )
      return fail(res, "Invalid selection");
    const rows = await visible(req, ids);
    if (rows.length !== ids.length)
      return fail(res, "Selection unavailable", 403);
    const update = {},
      selector = { _id: { $in: ids }, ...req.scope };
    let description;
    if(action==='confirm'){
      if(rows.some(c=>!c.dynamicFields?.interviewDate||c.pipelineArchivedAt))return fail(res,'An active scheduled interview is required.');
      update.$set={interviewConfirmedAt:new Date()};description='Interview confirmed';
    } else if (action === "assign") {
      const owner = req.body.owner;
      if (
        !req.lead ||
        !id(owner) ||
        !(await User.exists({
          _id: owner,
          designation: "Recruiter",
          isDisabled: { $ne: true },
          ...(req.scope.createdBy
            ? { $and: [{ _id: req.scope.createdBy }] }
            : {}),
        }))
      )
        return fail(res, "Choose a recruiter in your team", 403);
      const allowed = await Job.distinct("_id", {
        ...req.jobs,
        assignedRecruiters: owner,
      });
      if (rows.some((c) => !allowed.some((j) => String(j) === String(c.jobId))))
        return fail(
          res,
          "Recruiter must be allocated to every selected requirement.",
        );
      update.$set = { createdBy: owner };
      description = "Reassigned to " + (await User.findById(owner)).name;
    } else if (action === "follow" || action === "done") {
      const when = new Date(req.body.date);
      if (
        action === "follow" &&
        (!Number.isFinite(+when) || +when <= Date.now())
      )
        return fail(res, "Choose a future follow-up date");
      update.$set = { nextContactAt: action === "done" ? null : when };
      description =
        action === "done"
          ? "Follow-up completed"
          : "Follow-up scheduled · " + when.toISOString();
    } else if (action === "archive" || action === "restore") {
      if (
        !req.lead ||
        rows.some((c) =>
          action === "archive"
            ? !closed.includes(stage(c)) || c.pipelineArchivedAt
            : !c.pipelineArchivedAt,
        )
      )
        return fail(
          res,
          "Supervisors can archive closed outcomes or restore archived records.",
          403,
        );
      selector.pipelineArchivedAt = action === "archive" ? null : { $ne: null };
      if (action === "archive")
        selector.status = { $in: ["Joined", "Rejected", "Dropped"] };
      update.$set = {
        pipelineArchivedAt: action === "archive" ? new Date() : null,
      };
      description =
        action === "archive"
          ? "Archived from pipeline"
          : "Restored to pipeline";
    } else if (action === "screen") {
      const c = rows[0],
        { answers, questions } = req.body;
      const job = await Job.findById(c.jobId);
      if (
        rows.length !== 1 ||
        c.pipelineArchivedAt ||
        !Array.isArray(answers) ||
        !answers.length ||
        answers.length !== job.screeningQuestions.length ||
        JSON.stringify(questions) !== JSON.stringify(job.screeningQuestions) ||
        answers.some((a) => typeof a !== "string" || a.length > 1500)
      )
        return fail(
          res,
          "Answer every current question. Refresh if the requirement changed.",
        );
      const screening = questions.map((question, i) => ({
        question,
        answer: answers[i].trim(),
      }));
      if (missing(job, screening).length)
        return fail(res, "Complete the required answers.");
      const previous = (c.screening || []).filter(
        (a) => !questions.includes(a.question) && a.answer,
      );
      update.$set = { screening: [...screening, ...previous] };
      screening.forEach(({ answer }, i) => {
        update.$set["dynamicFields.question_" + i] = answer;
      });
      if (!req.body.version || c.updatedAt?.toISOString() !== req.body.version)
        return fail(res, "Candidate changed. Refresh before saving.", 409);
      description = "Screening answers saved";
    } else {
      if (typeof tag !== "string" || !tag.trim() || tag.length > 40)
        return fail(res, "Enter a tag of up to 40 characters.");
      update[action === "tag" ? "$addToSet" : "$pull"] = {
        pipelineTags: tag.trim(),
      };
      description =
        (action === "tag" ? "Added tag · " : "Removed tag · ") + tag.trim();
    }
    selector.$or = rows.map((c) => ({ _id: c._id, updatedAt: c.updatedAt }));
    update.$push = {
      pipelineEvents: {
        action: description,
        actor: req.user.name,
        timestamp: new Date(),
      },
    };
    const result = await Candidate.updateMany(selector, update);
    if (result.matchedCount !== ids.length)
      return fail(
        res,
        "Some records changed and were skipped. Refresh before retrying.",
        409,
      );
    res.json({ ok: true });
  }),
);
router.post(
  "/:id/move",
  route(async (req, res) => {
    const [c] = id(req.params.id) ? await visible(req, [req.params.id]) : [];
    if (!c || !c.updatedAt || c.updatedAt.toISOString() !== req.body.version)
      return fail(res, "Candidate changed. Refresh the board.", 409);
    const job = await Job.findById(c.jobId);
    if (!job || job.status !== "Open")
      return fail(res, "Choose an open requirement.");
    try {
      req.body = moveBody(c, job, req.body, req.user);
    } catch (e) {
      return fail(res, e.message);
    }
    req.pipelineVersion = c.updatedAt;
    return updateCandidateStatus(req, res);
  }),
);
module.exports = router;
