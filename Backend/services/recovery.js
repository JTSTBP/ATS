const mongoose = require("mongoose");
const Candidate = require("../models/CandidatesByJob");
const Job = require("../models/Jobs");
const Source = require("../models/SourcedCandidate");
const { isOwner } = require("./businessAccess");
const id = (x) => new mongoose.Types.ObjectId(x);
const valid = (x) => typeof x === "string" && /^[a-f0-9]{24}$/i.test(x);
const check = (ok, message, status = 409) => {
  if (!ok) throw Object.assign(new Error(message), { recovery: status });
};
const model = (kind) => (kind === "source" ? Source : Candidate);
const vault = (kind) => model(kind).db.collection("recoveryrecords");
const log = (kind) => model(kind).db.collection("recoveryaudit");
const policy = () => Candidate.db.collection("recoverysettings");
const title = (c) =>
  String(
    c.name ||
      c.dynamicFields?.candidateName ||
      c.dynamicFields?.CandidateName ||
      c.dynamicFields?.Name ||
      "Unnamed candidate",
  ).slice(0, 150);
const actor = (user) => ({ actor: user._id, by: user.name, at: new Date() });
const audit = (kind, user, action, target, reason, session) =>
  log(kind).insertOne(
    { kind, ...actor(user), action, target, reason },
    { session },
  );
const handle = (fn) => async (req, res, next) => {
  try {
    res.set("Cache-Control", "private, no-store");
    await fn(req, res, next);
  } catch (e) {
    if (e.recovery)
      return res
        .status(e.recovery)
        .json({ success: false, message: e.message });
    console.error("Recovery operation failed", e.name, e.code);
    res
      .status(e.code === 11000 ? 409 : 503)
      .json({
        success: false,
        message:
          e.code === 11000
            ? "Record already exists. Refresh and check for duplicates."
            : "Recovery storage unavailable. Check database connectivity and transaction support.",
      });
  }
};
async function scope(req, res, next) {
  if (
    !["Admin", "Mentor", "Manager", "Recruiter"].includes(req.user.designation)
  )
    return res.sendStatus(403);
  await require("./teamScope")(req);
  next();
}
async function visible(req, uid) {
  check(valid(uid), "Invalid record.", 400);
  const c = await Candidate.findOne({ ...req.scope, _id: uid }).lean();
  check(
    c &&
      (req.user.designation === "Admin" ||
        (await Job.exists({ ...req.jobs, _id: c.jobId }))),
    "Candidate unavailable.",
    403,
  );
  return c;
}
async function version(kind, c, field, user, session) {
  const value = c[field];
  if (!value || (Array.isArray(value) && !value.length)) return;
  await vault(kind).insertOne(
    {
      kind,
      field,
      value,
      target: c._id,
      label: title(c),
      job: c.jobId || c.requirementId,
      ...actor(user),
    },
    { session },
  );
  await audit(
    kind,
    user,
    "Saved previous " + field,
    c._id,
    "Before change",
    session,
  );
}
async function snapshot(req, field) {
  const c = await visible(req, req.params.id || req.params.candidateId);
  await version("candidate", c, field, req.user);
}
async function recount(job, session) {
  const count = await Candidate.countDocuments({ jobId: job }).session(session);
  await Job.updateOne(
    { _id: job },
    { $set: { candidateCount: count } },
    { session },
  );
}
async function remove(
  kind,
  ids,
  user,
  filter = {},
  reason = "Moved to recovery",
) {
  const M = model(kind);
  check(
    ids.length && ids.length <= 500,
    "Select up to 500 records at a time.",
    400,
  );
  await M.db.transaction(async (session) => {
    const rows = await M.collection
      .find({ ...filter, _id: { $in: ids } }, { session })
      .toArray();
    check(
      rows.length === ids.length,
      "Records changed. Refresh before deleting.",
    );
    const now = new Date();
    if (kind === "source") {
      const match = { candidateId: { $in: ids } };
      const messages = require("../models/Communication").collection;
      check(
        !(await messages.findOne(
          { ...match, status: { $in: ["pending", "sending"] } },
          { session },
        )),
        "A message is being sent. Retry later.",
      );
      await messages.updateMany(
        {
          ...match,
          status: {
            $in: ["scheduled", "generated", "reviewed", "failed", "queued"],
          },
        },
        {
          $set: {
            status: "stopped",
            stoppedAt: now,
            stopReason: "candidate_deleted",
          },
        },
        { session },
      );
      await require("../models/FollowUp").collection.updateMany(
        { ...match, status: { $in: ["Pending", "Overdue"] } },
        { $set: { status: "Cancelled" } },
        { session },
      );
    } else {
      const rounds = M.db.collection("interviewrounds");
      check(
        !(await rounds.findOne(
          { candidate: { $in: ids }, active: { $exists: true } },
          { session },
        )),
        "Cancel or complete the active interview first.",
      );
      await rounds.updateMany(
        { candidate: { $in: ids } },
        { $unset: { hash: "", expires: "" } },
        { session },
      );
    }
    await vault(kind).insertMany(
      rows.map((c) => ({
        kind,
        target: c._id,
        label: title(c),
        job: c.jobId || c.requirementId,
        record: c,
        field: "record",
        ...actor(user),
      })),
      { session },
    );
    await log(kind).insertMany(
      rows.map((c) => ({
        kind,
        target: c._id,
        action: "Moved to recovery",
        reason,
        ...actor(user),
      })),
      { session },
    );
    check(
      (await M.collection.deleteMany({ _id: { $in: ids } }, { session }))
        .deletedCount === ids.length,
      "Concurrent change. Retry.",
    );
    if (kind === "candidate")
      for (const j of new Set(rows.map((c) => String(c.jobId))))
        if (valid(j)) await recount(j, session);
  });
}
const removeCandidate = handle(async (req, res) => {
  const c = await visible(req, req.params.id);
  check(
    req.lead || ["New", "Hold", "Not responding"].includes(c.status),
    "Supervisor required.",
    403,
  );
  await remove("candidate", [c._id], req.user, {
    updatedAt: c.updatedAt,
    createdBy: c.createdBy,
    status: c.status,
  });
  res.json({ success: true, message: "Moved to recovery" });
});
const settings = async () =>
  (await policy().findOne({ _id: "retention" })) || { days: 0 };
async function restore(kind, key, user, reason, purge) {
  const M = model(kind);
  const cfg = await settings();
  await M.db.transaction(async (session) => {
    const v = await vault(kind).findOne({ _id: key, kind }, { session });
    check(v, "Recovery item no longer available.");
    if (purge) {
      check(
        isOwner(user) &&
          cfg.days > 0 &&
          +v.at <= Date.now() - cfg.days * 86400000,
        "Outside the approved retention window.",
        403,
      );
      await vault(kind).deleteOne({ _id: key }, { session });
      await audit(
        kind,
        user,
        "Purged recovery copy · " + v.field,
        v.target,
        reason,
        session,
      );
      return;
    }
    const current = await M.collection.findOne({ _id: v.target }, { session });
    check(
      await Job.exists({ _id: v.job }),
      "Restore the original requirement first.",
    );
    if (v.field === "record") {
      check(!current, "The original ID is already active.");
      const c = v.record;
      check(
        await require("../models/Users").exists({
          _id: c.createdBy || c.recruiterId,
          isDisabled: { $ne: true },
        }),
        "The original owner is missing or disabled.",
      );
      if (kind === "source")
        check(
          !(await Candidate.exists({ _id: v.target })),
          "Candidate already moved to lineup.",
        );
      const email =
        kind === "source"
          ? c.email
          : c.dynamicFields?.Email || c.dynamicFields?.email;
      const phone =
        kind === "source"
          ? c.phoneNumber
          : c.dynamicFields?.Phone || c.dynamicFields?.phone;
      const clauses = [];
      if (email)
        for (const k of kind === "source"
          ? ["email"]
          : ["dynamicFields.Email", "dynamicFields.email"])
          clauses.push({ [k]: String(email) });
      if (phone)
        for (const k of kind === "source"
          ? ["phoneNumber"]
          : ["dynamicFields.Phone", "dynamicFields.phone"])
          clauses.push({ [k]: String(phone) });
      if (clauses.length)
        check(
          !(await M.collection.findOne(
            {
              [kind === "source" ? "requirementId" : "jobId"]: v.job,
              $or: clauses,
            },
            { session, collation: { locale: "en", strength: 2 } },
          )),
          "Possible duplicate in this requirement. Resolve it before restoration.",
        );
      c.updatedAt = new Date();
      await M.collection.insertOne(c, { session });
      if (kind === "candidate") await recount(v.job, session);
    } else {
      check(current, "Restore the candidate record first.");
      check(
        [
          "resumeUrl",
          "resumeFileUrl",
          "offerLetter",
          "notes",
          "comments",
        ].includes(v.field),
        "Unsupported version.",
      );
      check(
        String(current.jobId || current.requirementId) === String(v.job),
        "Requirement has changed.",
      );
      await version(kind, current, v.field, user, session);
      await M.collection.updateOne(
        { _id: v.target },
        { $set: { [v.field]: v.value, updatedAt: new Date() } },
        { session },
      );
    }
    await vault(kind).deleteOne({ _id: key }, { session });
    await audit(kind, user, "Restored · " + v.field, v.target, reason, session);
  });
}
async function reopen(req, res) {
  const c = await visible(req, req.params.id);
  const reason = String(req.body.reason || "")
    .trim()
    .slice(0, 500);
  check(reason && req.lead, "Supervisor and reason required.", 403);
  check(
    ["Rejected", "Dropped"].includes(c.status) &&
      (await Job.exists({ _id: c.jobId, status: "Open" })),
    "Only rejected or dropped profiles on open requirements can reopen.",
  );
  const now = new Date();
  await Candidate.db.transaction(async (session) => {
    check(
      !(await Candidate.db
        .collection("interviewrounds")
        .findOne({ candidate: c._id, active: { $exists: true } }, { session })),
      "Complete or cancel the active interview before reopening.",
    );
    const result = await Candidate.updateOne(
      { _id: c._id, status: c.status, updatedAt: c.updatedAt },
      {
        $set: {
          status: "New",
          pipelineStageAt: now,
          pipelineReopenedAt: now,
          UpdatedStatusBy: req.user._id,
          "lineupApproval.status": "Pending",
        },
        $unset: {
          pipelineArchivedAt: 1,
          rejectionReason: 1,
          rejectedBy: 1,
          droppedBy: 1,
          interviewStage: 1,
          interviewConfirmedAt: 1,
          nextContactAt: 1,
          selectionDate: 1,
          joiningDate: 1,
          expectedJoiningDate: 1,
          "dynamicFields.interviewDate": 1,
          "lineupApproval.reviewedBy": 1,
          "lineupApproval.reviewedAt": 1,
        },
        $push: {
          statusHistory: {
            status: "New",
            pipelineLabel: "New",
            updatedBy: req.user._id,
            timestamp: now,
            comment: "Reopened from " + c.status + " · " + reason,
          },
          pipelineEvents: {
            action: "Reopened · " + reason,
            actor: req.user.name,
            timestamp: now,
          },
        },
      },
      { session },
    );
    check(result.modifiedCount === 1, "Candidate changed. Refresh and retry.");
    await audit(
      "candidate",
      req.user,
      "Reopened from " + c.status,
      c._id,
      reason,
      session,
    );
  });
  res.json({ ok: true });
}
module.exports = {
  scope,
  handle,
  check,
  valid,
  id,
  visible,
  removeCandidate,
  remove,
  version,
  snapshot,
  restore,
  reopen,
  vault,
  log,
  settings,
  policy,
  actor,
  audit,
  isOwner,
};
