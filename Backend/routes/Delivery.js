const m = require("mongoose"),
  C = require("../models/CandidatesByJob"),
  Job = require("../models/Jobs"),
  User = require("../models/Users");
const {
  iso,
  days,
  shift,
  metrics,
  health,
  milestones,
} = require("../services/delivery");
const { stage } = require("../services/pipelineRules");
const { calendar } = require("../services/workflowReport");
const schema = new m.Schema({
  kind: String,
  subject: String,
  action: String,
  by: String,
  actor: String,
  at: { type: Date, default: Date.now },
  note: String,
  reason: String,
  due: String,
  assignee: String,
  backup: String,
  deadline: String,
  priority: String,
  goal: Number,
  month: String,
  period: Number,
  ref: String,
  repeat: Number,
  private: Boolean,
});
schema.index(
  { kind: 1, subject: 1, ref: 1 },
  { unique: true, partialFilterExpression: { action: "Complete" } },
);
schema.index({ subject: 1, kind: 1, at: -1 });
const Log = m.model("DeliveryEvent", schema);
const uid = (x) => String(x?._id || x || "");
const valid = (x) => typeof x === "string" && /^[a-f0-9]{24}$/.test(x);
const text = (s, n = 800) =>
  typeof s === "string" ? s.trim().slice(0, n) : "";
const date = (s) =>
  typeof s === "string" &&
  /^20\d\d-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s
    ? s
    : "";
const period = (s) =>
  typeof s === "string" && date(s + "-01") ? s : iso(new Date()).slice(0, 7);
const name = (c) =>
  c.dynamicFields?.candidateName ||
  c.dynamicFields?.CandidateName ||
  c.dynamicFields?.Name ||
  "Candidate";
const actions = {
  job: [
    "Duplicate requirement",
    "Reopen",
    "Briefing",
    "Acknowledge",
    "Pause",
    "Resume",
    "Comment",
    "Task",
    "Complete",
    "Reply",
    "Pin",
  ],
  candidate: [
    "Correction",
    "Resubmitted",
    "Accepted correction",
    "Client contacted",
    "Feedback received",
    "Client offer pending",
    "Offer released",
    "Offer accepted",
    "Resigned",
    "Notice period",
    "Joining confirmed",
    "Joined follow-up",
    "Counteroffer",
    "Competing offer",
    "Documents",
    "Dropout",
    "Replacement requested",
    "Replacement approved",
    "Replacement closed",
    "Comment",
    "Task",
    "Complete",
    "Reply",
    "Private note",
    "Milestone complete",
  ],
  client: [
    "Assign coordinator",
    "Meeting",
    "Instructions",
    "Comment",
    "Task",
    "Complete",
    "Reply",
  ],
  user: [
    "Target",
    "Coaching",
    "Training",
    "Improvement plan",
    "Task",
    "Complete",
    "Reply",
  ],
};
const leads = [
  "Duplicate requirement",
  "Reopen",
  "Briefing",
  "Pause",
  "Resume",
  "Correction",
  "Accepted correction",
  "Replacement approved",
  "Replacement closed",
  "Target",
  "Coaching",
  "Training",
  "Improvement plan",
  "Pin",
];
const group = (arr, key) => {
  const map = new Map();
  for (const x of arr) {
    const k = key(x);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(x);
  }
  return (k) => map.get(k) || [];
};
async function scope(req) {
  const me = uid(req.user),
    admin = req.user.designation === "Admin";
  const people = await User.find({
    ...(!admin ? { _id: req.scope.createdBy } : {}),
    isDisabled: { $ne: true },
  })
    .select("name designation reporter")
    .lean();
  const jobs = await Job.find(req.jobs)
    .select(
      "title assignedRecruiters assignedMentors clientId createdAt status closureDate noOfPositions",
    )
    .populate("clientId", "companyName")
    .lean();
  const clients = [
    ...new Map(
      jobs.filter((j) => j.clientId).map((j) => [uid(j.clientId), j.clientId]),
    ).values(),
  ];
  return { me, admin, people, jobs, clients };
}
function canRead(scope, kind, subject) {
  return (
    { job: scope.jobs, user: scope.people, client: scope.clients }[kind] || []
  ).some((x) => uid(x) === subject);
}
// Client assignments grant only shared-profile feedback access.
async function coordinated(me, subject) {
  const latest = await Log.aggregate([
    { $match: { kind: "client", action: "Assign coordinator" } },
    { $sort: { at: -1, _id: -1 } },
    {
      $group: {
        _id: "$subject",
        owner: { $first: "$assignee" },
        backup: { $first: "$backup" },
      },
    },
    { $match: { $or: [{ owner: me }, { backup: me }] } },
  ]);
  if (!latest.length) return [];
  const jobs = await Job.find({
    clientId: { $in: latest.map((x) => x._id) },
    status: "Open",
  })
    .select("clientId title")
    .populate("clientId", "companyName")
    .lean();
  const rows = await C.find({
    ...(subject ? { _id: subject } : {}),
    jobId: { $in: jobs.map((j) => j._id) },
    status: "Interviewed",
    pipelineArchivedAt: null,
  })
    .select(
      "jobId interviewStage status pipelineStageAt statusHistory.timestamp createdAt dynamicFields.candidateName dynamicFields.CandidateName dynamicFields.Name",
    )
    .lean();
  return rows
    .filter((c) => stage(c) === "Profile Shared")
    .map((c) => ({ ...c, job: jobs.find((j) => uid(j) === uid(c.jobId)) }));
}
actions.coordination = ["Client contacted", "Feedback received"];
async function permitted(req, s, kind, subject) {
  if (!Object.hasOwn(actions, kind) || !valid(subject)) return false;
  if (kind === "coordination")
    return (await coordinated(s.me, subject)).length > 0;
  if (kind === "candidate")
    return !!(await C.exists({
      ...req.scope,
      _id: subject,
      jobId: { $in: s.jobs.map((j) => j._id) },
    }));
  return canRead(s, kind, subject);
}
const visible = (me) => ({ $or: [{ private: { $ne: true } }, { by: me }] });
async function overview(req, alerts = false) {
  const { me, people, jobs, clients, admin } = await scope(req);
  const now = new Date(),
    today = iso(now),
    month = period(req.query.month),
    cfg = await calendar();
  const criteria = { ...req.scope, jobId: { $in: jobs.map((j) => j._id) } };
  if (alerts)
    criteria.$or = [
      { status: { $in: ["Interviewed", "Selected", "Joined", "Dropped"] } },
      {
        _id: {
          $in: await Log.distinct("subject", {
            kind: "candidate",
            action: { $in: ["Correction", "Task", "Comment", "Reply"] },
          }),
        },
      },
    ];
  const candidates = await C.find(criteria)
    .select(
      alerts
        ? "jobId createdBy status createdAt selectionDate joiningDate expectedJoiningDate pipelineStageAt interviewStage pipelineArchivedAt"
        : "jobId createdBy status createdAt statusHistory.timestamp statusHistory.pipelineLabel statusHistory.status selectionDate joiningDate expectedJoiningDate pipelineStageAt interviewStage rejectedBy rejectionReason pipelineArchivedAt nextContactAt contactSource dynamicFields.candidateName dynamicFields.CandidateName dynamicFields.Name",
    )
    .lean();
  const subjects = [...jobs, ...clients, ...people, ...candidates].map(uid);
  const events = await Log.find({ subject: { $in: subjects }, ...visible(me) })
    .sort({ at: -1, _id: -1 })
    .lean();
  const history = group(events, (x) => x.kind + x.subject);
  const byJob = group(candidates, (c) => uid(c.jobId)),
    byRecruiter = group(candidates, (c) => uid(c.createdBy));
  const labels = new Map(
    [...people, ...jobs, ...clients, ...candidates].map((x) => [
      uid(x),
      x.name || x.title || x.companyName || name(x),
    ]),
  );
  const tasks = [],
    quality = [],
    placements = [],
    feedback = [],
    requirements = [],
    targets = [];
  const add = (
    kind,
    subject,
    Task,
    Due,
    owner,
    ref = "",
    priority = "Normal",
  ) =>
    tasks.push({
      kind,
      subject,
      Subject: labels.get(subject),
      Task,
      Due,
      Owner: labels.get(owner) || "Team",
      owner,
      ref,
      Priority: priority,
    });
  const done = new Set(
    events.filter((e) => e.action === "Complete").map((e) => e.ref),
  );
  for (const e of events) {
    if (e.action === "Task" && !done.has(uid(e)))
      add(e.kind, e.subject, e.note, e.due, e.assignee, uid(e), e.priority);
    if (
      ["Comment", "Reply"].includes(e.action) &&
      e.assignee === me &&
      !done.has(uid(e))
    )
      add(e.kind, e.subject, "Mention · " + e.note, iso(e.at), me, uid(e));
  }
  for (const u of people.filter((x) => x.designation === "Recruiter")) {
    const log = history("user" + uid(u));
    const goal =
      log.find((e) => e.action === "Target" && e.month === month)?.goal || 5;
    if (!alerts)
      targets.push(metrics(u, byRecruiter(uid(u)), month, goal, cfg, today));
  }
  const startOfDay = new Date(today + "T00:00:00+05:30");
  const onLeave = new Set(
    (
      await require("../models/Leaves").distinct("user", {
        status: "Approved",
        leaveCategory: "Full Day",
        fromDate: { $lt: new Date(+startOfDay + 86400000) },
        toDate: { $gte: startOfDay },
      })
    ).map(uid),
  );
  const clientRows = clients.map((x) => {
    const config = history("client" + uid(x)).find(
      (e) => e.action === "Assign coordinator",
    );
    return {
      id: uid(x),
      Client: x.companyName,
      Coordinator: labels.get(config?.assignee),
      Backup: labels.get(config?.backup),
      owner:
        onLeave.has(config?.assignee) &&
        config?.backup &&
        !onLeave.has(config.backup)
          ? config.backup
          : config?.assignee,
      Coverage: onLeave.has(config?.assignee)
        ? config?.backup && !onLeave.has(config.backup)
          ? "Backup"
          : "Cover needed"
        : "Primary",
      period: config?.period || 90,
      Pending: 0,
      Overdue: 0,
    };
  });
  const accounts = new Map(clientRows.map((x) => [x.id, x]));
  for (const j of jobs) {
    const key = uid(j),
      logs = history("job" + key),
      plan = logs.find((e) => e.action === "Briefing") || {};
    let paused = "",
      pausedDays = 0;
    for (const e of [...logs].reverse()) {
      if (e.action === "Pause" && !paused) paused = iso(e.at);
      if (e.action === "Resume" && paused) {
        pausedDays += days(paused, iso(e.at));
        paused = "";
      }
    }
    const batch = byJob(key);
    if (
      !paused &&
      j.status === "Open" &&
      plan.due &&
      !batch.some((c) =>
        ["Interviewed", "Selected", "Joined"].includes(c.status),
      )
    )
      add(
        "job",
        key,
        "First submission due",
        plan.due,
        plan.assignee,
        "",
        "High",
      );
    if (
      !paused &&
      j.status === "Open" &&
      plan.at &&
      j.assignedRecruiters?.some((r) => uid(r) === me) &&
      !logs.some(
        (e) => e.action === "Acknowledge" && e.by === me && e.at >= plan.at,
      )
    )
      add("job", key, "Acknowledge briefing", iso(plan.at), me);
    if (!alerts) {
      const row = health(j, batch, { ...plan, pausedDays, paused }, today);
      const actual = Number(plan.goal) || 0;
      const assigned = j.assignedRecruiters?.length || 0;
      const opportunities = Math.max(
        0,
        row.Remaining * 3 - row["Active profiles"],
      );
      row["Extra recruiters"] =
        actual && row["Days left"] > 0
          ? Math.max(
              0,
              Math.ceil(opportunities / actual / row["Days left"]) - assigned,
            )
          : null;
      requirements.push({
        ...row,
        Primary: labels.get(plan.assignee),
        Backup: labels.get(plan.backup),
        Difficulty: plan.reason,
        "Daily target": plan.goal,
        "Submission due": plan.due,
        Briefing: plan.note,
        Acknowledged: logs.some(
          (e) =>
            e.action === "Acknowledge" &&
            e.by === me &&
            (!plan.at || e.at >= plan.at),
        )
          ? "Yes"
          : "No",
      });
    }
    const account = accounts.get(uid(j.clientId));
    for (const c of batch) {
      const id = uid(c),
        owner = uid(c.createdBy),
        log = history("candidate" + id),
        current = stage(c);
      const item = {
        id,
        Candidate: name(c),
        Recruiter: labels.get(owner),
        Requirement: j.title,
        Client: account?.Client,
        Stage: current,
      };
      const correction = log.find((e) =>
        ["Correction", "Resubmitted", "Accepted correction"].includes(e.action),
      );
      if (correction || c.status === "Rejected" || current === "New")
        quality.push({
          ...item,
          Review: correction?.action || c.rejectedBy,
          Reason:
            correction?.reason ||
            log.find((e) => e.action === "Correction")?.reason ||
            c.rejectionReason,
          Notes: correction?.note,
        });
      if (c.pipelineArchivedAt) continue;
      if (correction?.action === "Correction")
        add(
          "candidate",
          id,
          "Correct · " + correction.reason,
          correction.due || iso(correction.at),
          owner,
        );
      if (correction?.action === "Resubmitted")
        add(
          "candidate",
          id,
          "Review correction",
          iso(correction.at),
          uid(j.assignedMentors?.[0]),
        );
      if (current === "Profile Shared" && !paused && j.status === "Open") {
        const since =
          c.pipelineStageAt ||
          c.statusHistory?.at(-1)?.timestamp ||
          c.createdAt;
        const last = log.find(
          (e) =>
            ["Client contacted", "Feedback received"].includes(e.action) &&
            e.at >= since,
        );
        const hours = Math.floor((now - since) / 3600000);
        const responsible = account?.owner || owner;
        if (last?.action !== "Feedback received") {
          if (account) {
            account.Pending++;
            if (hours >= 24) account.Overdue++;
          }
          const escalated =
            hours >=
            { Admin: 96, Manager: 72, Mentor: 48, Recruiter: 24 }[
              req.user.designation
            ];
          const due = last?.due || iso(+since + 86400000);
          feedback.push({
            ...item,
            Coordinator: labels.get(responsible),
            "Hours waiting": hours,
            Followup: due,
            Notes: last?.note,
            Escalation:
              hours >= 96
                ? "Admin"
                : hours >= 72
                  ? "Manager"
                  : hours >= 48
                    ? "Lead"
                    : hours >= 24
                      ? "Coordinator"
                      : "Pending",
          });
          if (!alerts || escalated || (responsible === me && due <= today))
            add(
              "candidate",
              id,
              "Collect client feedback",
              escalated ? today : due,
              responsible,
              "",
              escalated ? "High" : "Normal",
            );
        }
      }
      if (["Joined", "Selected", "Dropped"].includes(c.status)) {
        const date =
          iso(c.joiningDate) ||
          log.find(
            (e) =>
              ["Joining confirmed", "Offer accepted"].includes(e.action) &&
              e.due,
          )?.due ||
          iso(c.expectedJoiningDate);
        const period = account?.period || 90;
        const latest = log.find((e) =>
          [
            "Client offer pending",
            "Offer released",
            "Offer accepted",
            "Resigned",
            "Notice period",
            "Joining confirmed",
            "Joined follow-up",
            "Dropout",
          ].includes(e.action),
        );
        const replacement = log.find((e) => e.action.startsWith("Replacement"));
        placements.push({
          ...item,
          Progress: latest?.action || current,
          Joining: date,
          Expiry: c.joiningDate ? shift(iso(c.joiningDate), period) : "",
          Replacement: replacement?.action,
          Risk: log.some((e) =>
            ["Counteroffer", "Competing offer"].includes(e.action),
          )
            ? "Review"
            : "",
          Reason: latest?.reason,
        });
        if (replacement && replacement.action !== "Replacement closed")
          add(
            "candidate",
            id,
            replacement.action,
            replacement.due || iso(replacement.at),
            owner,
          );
        if (c.status !== "Dropped" && latest?.action !== "Dropout") {
          if (!date)
            add(
              "candidate",
              id,
              "Confirm offer and joining date",
              iso(c.selectionDate || c.createdAt),
              owner,
            );
          else {
            const next = milestones(date, period)
              .filter((m) =>
                c.status === "Joined" ? m.due > date : m.due <= date,
              )
              .filter(
                (m) =>
                  !log.some(
                    (e) =>
                      e.action === "Milestone complete" &&
                      e.ref === m.title &&
                      e.due === m.due,
                  ),
              );
            const task =
              next
                .filter(
                  (m) =>
                    m.due <= today &&
                    m.due >= iso(c.selectionDate || c.createdAt),
                )
                .at(-1) || next.find((m) => m.due > today);
            if (task)
              add("candidate", id, task.title, task.due, owner, "milestone");
          }
        }
      }
    }
  }
  tasks.sort((a, b) => a.Due.localeCompare(b.Due));
  if (!admin) {
    const normal = new Set(candidates.map(uid));
    const extra = (await coordinated(me)).filter((c) => !normal.has(uid(c)));
    const updates = await Log.find({
      kind: "candidate",
      subject: { $in: extra.map(uid) },
      action: { $in: actions.coordination },
    })
      .sort({ at: -1, _id: -1 })
      .lean();
    for (const c of extra) {
      const since =
        c.pipelineStageAt || c.statusHistory?.at(-1)?.timestamp || c.createdAt;
      const last = updates.find((e) => e.subject === uid(c) && e.at >= since);
      if (last?.action === "Feedback received") continue;
      const due = last?.due || iso(+since + 86400000);
      const hours = Math.floor((now - since) / 3600000);
      labels.set(uid(c), name(c));
      feedback.push({
        kind: "coordination",
        id: uid(c),
        Candidate: name(c),
        Requirement: c.job.title,
        Client: c.job.clientId?.companyName,
        Stage: "Profile Shared",
        Coordinator: req.user.name,
        "Hours waiting": hours,
        Followup: due,
        Notes: last?.note,
        Escalation:
          hours >= 96
            ? "Admin"
            : hours >= 72
              ? "Manager"
              : hours >= 48
                ? "Lead"
                : hours >= 24
                  ? "Coordinator"
                  : "Pending",
      });
      add("coordination", uid(c), "Collect client feedback", due, me);
    }
  }
  if (alerts) return tasks.filter((t) => t.Due <= today);
  const teams = targets
    .map((t) => {
      const u = people.find((x) => uid(x) === t.id);
      return { ...t, Team: labels.get(uid(u.reporter)) || "Unassigned" };
    })
    .sort((a, b) => b.Selections - a.Selections);
  const daily = new Map();
  for (const c of candidates) {
    const d = iso(c.createdAt);
    if (!d.startsWith(month)) continue;
    const who = labels.get(uid(c.createdBy)) || "Unassigned",
      key = d + uid(c.createdBy);
    const x = daily.get(key) || {
      Date: d,
      Recruiter: who,
      Uploads: 0,
      Approved: 0,
      "First pass": 0,
      Corrections: 0,
      "Internal rejections": 0,
    };
    x.Uploads++;
    const corrected = history("candidate" + uid(c)).some(
      (e) => e.action === "Correction",
    );
    if (corrected) x.Corrections++;
    if (
      c.statusHistory?.some((h) => h.status === "Shortlisted") ||
      ["Shortlisted", "Interviewed", "Selected", "Joined"].includes(c.status)
    ) {
      x.Approved++;
      if (!corrected) x["First pass"]++;
    }
    if (c.status === "Rejected" && c.rejectedBy !== "Client")
      x["Internal rejections"]++;
    daily.set(key, x);
  }
  const sourceRows = [
    ...new Set(
      candidates
        .filter((c) => iso(c.createdAt).startsWith(month))
        .map((c) => c.contactSource || "Unknown"),
    ),
  ].map((source) => {
    const batch = candidates.filter(
      (c) =>
        iso(c.createdAt).startsWith(month) &&
        (c.contactSource || "Unknown") === source,
    );
    const n = batch.filter((c) =>
      ["Selected", "Joined"].includes(c.status),
    ).length;
    return {
      Source: source,
      Uploads: batch.length,
      Selections: n,
      Conversion: Math.round((100 * n) / batch.length) + "%",
    };
  });
  return {
    today,
    month,
    people,
    admin,
    lead: req.lead,
    me,
    tasks,
    requirements,
    targets: teams,
    daily: [...daily.values()].sort((a, b) => b.Date.localeCompare(a.Date)),
    quality,
    clients: clientRows,
    feedback,
    placements,
    sources: sourceRows,
  };
}

function install(router, route) {
  router.get(
    "/delivery",
    route(async (req, res) => res.json(await overview(req))),
  );
  router.get(
    "/delivery/team",
    route(async (req, res) => {
      const { me, admin, people } = await scope(req);
      res.json({ me, admin, people, lead: req.lead });
    }),
  );
  router.get(
    "/delivery/:kind/:subject",
    route(async (req, res) => {
      const s = await scope(req),
        { kind, subject } = req.params;
      if (!(await permitted(req, s, kind, subject))) return res.sendStatus(403);
      res.json(
        await Log.find(
          kind === "coordination"
            ? {
                kind: "candidate",
                subject,
                action: { $in: actions.coordination },
              }
            : { kind, subject, ...visible(s.me) },
        )
          .sort({ at: -1, _id: -1 })
          .lean(),
      );
    }),
  );
  router.post(
    "/delivery/:kind/:subject",
    route(async (req, res) => {
      const s = await scope(req),
        { kind, subject } = req.params,
        b = req.body || {},
        action = b.action;
      if (
        !(await permitted(req, s, kind, subject)) ||
        !actions[kind].includes(action) ||
        (leads.includes(action) && !req.lead) ||
        (action === "Assign coordinator" && !s.admin)
      )
        return res.sendStatus(403);
      const entry = {
        kind: kind === "coordination" ? "candidate" : kind,
        subject,
        action,
        by: s.me,
        actor: req.user.name,
        private: action === "Private note",
        note: text(b.note),
        reason: text(b.reason, 120),
        due: date(b.due),
        deadline: date(b.deadline),
        priority: b.priority === "High" ? "High" : "Normal",
        ref: text(b.ref, 100),
        assignee: text(b.assignee),
        backup: text(b.backup),
        month: period(b.month),
      };
      const invalid = (message) => res.status(400).json({ message });
      if (
        ["Duplicate requirement", "Reopen", "Replacement approved"].includes(
          action,
        )
      ) {
        if (!s.admin) return res.sendStatus(403);
        if (!entry.note) return invalid("Add a title or reason.");
        if (action === "Reopen") {
          const job = await Job.findOneAndUpdate(
            { _id: subject, status: { $ne: "Open" } },
            { $set: { status: "Open", closureDate: entry.deadline || null } },
          );
          if (!job) return invalid("Already open.");
        } else {
          const replacement = action === "Replacement approved";
          const candidate =
            replacement && (await C.findById(subject).select("jobId status"));
          if (replacement) {
            const last = await Log.findOne({
              kind,
              subject,
              action: /^Replacement/,
            }).sort({ at: -1 });
            if (!last || last.action !== "Replacement requested")
              return invalid("Request a replacement first.");
          }
          const original = await Job.findById(
            replacement ? candidate.jobId : subject,
          )
            .select("+reviewGuide")
            .lean();
          if (!original) return invalid("Original requirement unavailable.");
          const copy = {
            ...original,
            title: entry.note,
            CreatedBy: req.user._id,
            UpdatedBy: req.user._id,
            status: "Open",
            candidateCount: 0,
            closureDate: entry.deadline || null,
            noOfPositions: replacement ? 1 : original.noOfPositions,
          };
          for (const key of [
            "_id",
            "__v",
            "createdAt",
            "updatedAt",
            "jdFile",
            "jdFileName",
            "replacementFor",
          ])
            delete copy[key];
          if (replacement) copy.replacementFor = subject;
          if (!copy.description || !copy.requirements)
            return invalid(
              "Complete the original job description and requirements before copying.",
            );
          let created;
          try {
            created = await Job.create(copy);
          } catch (error) {
            if (error.code === 11000)
              return invalid("A replacement requirement already exists.");
            if (error.name === "ValidationError")
              return invalid("Update the original requirement before copying.");
            throw error;
          }
          entry.ref = uid(created);
          await Log.create({
            kind: "job",
            subject: entry.ref,
            by: s.me,
            actor: req.user.name,
            action: replacement ? "Replacement" : "Copied",
            note: "From " + original.title,
            ref: subject,
          });
          if (original.clientId)
            await require("../models/Client").updateOne(
              { _id: original.clientId },
              { $inc: { jobCount: 1 } },
            );
        }
      }
      for (const key of ["assignee", "backup"])
        if (entry[key] && !canRead(s, "user", entry[key]))
          return invalid("Choose an active team member.");
      if (!req.lead && action === "Task" && entry.assignee !== s.me)
        return res.sendStatus(403);
      if (
        kind === "candidate" &&
        ["Task", "Comment", "Reply"].includes(action) &&
        entry.assignee
      ) {
        const c = await C.findById(subject).select("createdBy");
        if (entry.assignee !== s.me && entry.assignee !== uid(c.createdBy))
          return invalid("Choose yourself or the candidate owner.");
      }
      if (
        ["Task", "Assign coordinator", "Briefing"].includes(action) &&
        !entry.assignee
      )
        return invalid("Choose an owner.");
      if (
        [
          "Task",
          "Joining confirmed",
          "Replacement requested",
          "Client contacted",
        ].includes(action) &&
        !entry.due
      )
        return invalid("Choose a date.");
      if (action === "Target" || action === "Briefing") {
        entry.goal = Number(b.goal);
        if (
          !Number.isInteger(entry.goal) ||
          entry.goal < 1 ||
          entry.goal > 1000
        )
          return invalid("Use a target between 1 and 1000.");
      }
      if (action === "Assign coordinator") {
        entry.period = Number(b.period);
        if (
          !Number.isInteger(entry.period) ||
          entry.period < 1 ||
          entry.period > 730
        )
          return invalid("Check replacement days.");
      }
      if (["Correction", "Dropout"].includes(action) && !entry.reason)
        return invalid("Include a reason.");
      if (
        !entry.note &&
        ![
          "Acknowledge",
          "Complete",
          "Milestone complete",
          "Target",
          "Assign coordinator",
          "Resume",
          "Pause",
        ].includes(action)
      )
        return invalid("Add a note.");
      if (action === "Task")
        entry.repeat = [1, 7, 14, 30].includes(Number(b.repeat))
          ? Number(b.repeat)
          : 0;
      if (action === "Complete") {
        const task =
          valid(entry.ref) &&
          (await Log.findOne({
            _id: entry.ref,
            kind,
            subject,
            action: { $in: ["Task", "Comment", "Reply"] },
          }));
        if (!task || (task.assignee !== s.me && !req.lead))
          return res.sendStatus(403);
        const saved = await Log.updateOne(
          { kind, subject, action, ref: entry.ref },
          { $setOnInsert: entry },
          { upsert: true },
        );
        if (saved.upsertedCount && task.repeat)
          await Log.create({
            kind,
            subject,
            action: "Task",
            by: task.by,
            actor: task.actor,
            note: task.note,
            assignee: task.assignee,
            priority: task.priority,
            repeat: task.repeat,
            due: shift(task.due, task.repeat),
          });
      } else await Log.create(entry);
      res.json({ ok: true });
    }),
  );
}
module.exports = { install, overview, Log };
