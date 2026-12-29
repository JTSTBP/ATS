const {metrics} = require("./recruitmentAnalytics");
const Candidate = require("../models/CandidatesByJob");
const Job = require("../models/Jobs");
const User = require("../models/Users");
const { stage, answersFor } = require("./pipelineRules");
const { defaults, level, workHours, missing } = require("./workflow");
const mongoose = require("mongoose");
const Settings = mongoose.model(
  "WorkflowSettings",
  new mongoose.Schema({ _id: String, calendar: Object }, { timestamps: true }),
);
const calendar = async () =>
  (await Settings.findById("office").lean())?.calendar || defaults;
const roleLevel = { Admin: 3, Manager: 2, Mentor: 1, Recruiter: 1 };
const id = (x) => String(x?._id || x || "");
const iso = (d) => (d ? new Date(d).toISOString() : "");
const day = (a, b) =>
  a && b ? Math.round((new Date(b) - new Date(a)) / 8640000) / 10 : null;
const label = (h) => h.pipelineLabel || h.status;
const title = {
  New: "Mentor review",
  Shortlisted: "Profile sharing",
  "Profile Shared": "Client feedback",
  Interviewed: "Interview feedback",
  Hold: "On hold",
  "Not responding": "No response",
  "Follow-up": "Candidate follow-up",
  "No submissions": "No submissions",
};
async function report(req, mode) {
  const now = new Date(),
    historic = mode === "reports",
    cfg = await calendar();
  const jobs = await Job.find({
    ...req.jobs,
    ...(historic ? {} : { status: "Open" }),
  })
    .select(
      "title status clientId createdAt noOfPositions screeningQuestions screeningRules priority closureDate escalationHours assignedMentors assignedRecruiters",
    )
    .populate("clientId", "companyName clientName")
    .lean();
  const byJob = new Map(jobs.map((j) => [id(j), j]));
  const ids = jobs.map((j) => j._id);
  const candidates = await Candidate.find({
    ...req.scope,
    jobId: { $in: ids },

  })
    .select(
      mode==='alerts'? 'jobId createdBy status interviewStage statusHistory.timestamp pipelineStageAt createdAt rejectedBy pipelineArchivedAt lineupApproval nextContactAt' :
      (historic?"contactSource pipelineReopenedAt statusHistory.joiningDate ":"")+"jobId createdBy status interviewStage statusHistory.status statusHistory.timestamp statusHistory.pipelineLabel pipelineStageAt createdAt rejectedBy selectionDate joiningDate pipelineArchivedAt screening dynamicFields.candidateName dynamicFields.CandidateName dynamicFields.Name dynamicFields.interviewDate interviewConfirmedAt lineupApproval nextContactAt",
    )
    .lean();
  const booked = new Set((await mongoose.connection.collection("interviewrounds").distinct("candidate",{
    job:{$in:ids}, active:{$exists:true}
  })).map(String));
  const people = await User.find({})
    .select("name reporter designation secondary_managers")
    .lean();
  const staff = new Map(people.map((u) => [id(u), u]));
  const alerts = [],
    records = [],
    requirements = [],
    counts = new Map();
  const threshold = roleLevel[req.user.designation];
  function base(j, c) {
    const user = staff.get(id(c?.createdBy)),
      boss = staff.get(id(user?.reporter));
    const mentor =
      boss?.designation === "Mentor"
        ? boss
        : staff.get(id(j.assignedMentors?.[0]));
    const manager =
      boss?.designation === "Manager"
        ? boss
        : staff.get(id(mentor?.reporter)) ||
          staff.get(id(user?.secondary_managers?.[0]));
    return {
      job: id(j),
      requirement: j.title,
      client: j.clientId?.companyName || j.clientId?.clientName || "",
      recruiter: user?.name || "",
      mentor: mentor?.name || "",
      manager: manager?.name || "",
      candidate: c ? id(c) : "",
      name:
        c?.dynamicFields?.candidateName ||
        c?.dynamicFields?.CandidateName ||
        c?.dynamicFields?.Name ||
        "",
      date: iso(c?.createdAt || j.createdAt),
    };
  }
  function check(row, kind, start, j, end) {
    if (!start || !title[kind] || (!end&&j.status!=="Open")) return;
    const n = level(kind, start, end || now, cfg, j.escalationHours);
    if (!n) return;
    const entry = {
      ...row,
      task: title[kind],
      stage: kind,
      since: iso(start),
      hours: Math.floor(workHours(start, end || now, cfg)),
      tier: n,
      resolved: iso(end),
    };
    if (historic || (!end && n >= threshold)) alerts.push(entry);
  }
  for (const c of candidates) {
    const j = byJob.get(id(c.jobId)),
      key = id(j),
      current = stage(c),
      history = c.statusHistory || [];
    const last = c.pipelineStageAt || history.at(-1)?.timestamp || c.createdAt;
    const counter = counts.get(key) || { uploaded: 0, joined: 0, shared: 0 };
    counts.set(key, counter);
    counter.uploaded++;
    if(!counter.first||counter.first>c.createdAt)counter.first=c.createdAt;
    if (current === "Joined") counter.joined++;
    const row = mode==='alerts'?{candidate:id(c)}:base(j,c);
    if(mode==='alerts'){
      if(!c.pipelineArchivedAt&&c.lineupApproval?.status!=='Rejected'&&!['Joined','Dropped','Internal Rejected','Client Rejected'].includes(current)){
        if(!booked.has(String(c._id)))check(row,current,last,j);
        if(c.nextContactAt)check(row,'Follow-up',c.nextContactAt,j)
      }
      continue;
    }
    let prior = "New",
      since = c.createdAt,
      short,
      shared,
      selected = c.selectionDate;
    const reached = new Set(["New", current]);
    for (const h of history) {
      const next = label(h);
      if (!h.timestamp || next === prior) continue;
      if (historic) check(row, prior, since, j, h.timestamp);
      prior = next;
      since = h.timestamp;
      reached.add(next);
      if (next === "Shortlisted") short ??= since;
      if (next === "Profile Shared") shared ??= since;
      if (next === "Selected") selected ??= since;
    }
    if (current === "Profile Shared") shared ??= last;
    if (shared) counter.shared++;
    const live =
      !c.pipelineArchivedAt &&
      c.lineupApproval?.status !== "Rejected" &&
      !["Joined", "Dropped", "Internal Rejected", "Client Rejected"].includes(
        current,
      );
    if (live && j.status === "Open") {
      if(!booked.has(String(c._id)))check(row, current, last, j);
      if (c.nextContactAt) check(row, "Follow-up", c.nextContactAt, j);
    }
    if (historic || live)
      records.push({
        ...row,
        ...(historic?{channel:c.contactSource||"Unknown",analytics:metrics(c,now,live&&j.status==="Open")}:{}),
        stage: current,
        since: iso(last),
        days: day(last, now),
        missing: missing(j, answersFor(c, j.screeningQuestions)).length,
        questions: j.screeningQuestions?.length || 0,
        reviewHours: short
          ? Math.round(workHours(c.createdAt, short, cfg) * 10) / 10
          : null,
        feedbackDays: day(
          shared,
          history.find(
            (h) =>
              shared && h.timestamp > shared && label(h) !== "Profile Shared",
          )?.timestamp,
        ),
        selectDays: day(shared, selected),
        joinDays: day(shared, c.joiningDate),
        reached: [...reached],
        followUp: live ? iso(c.nextContactAt) : "",
        interviewDate:c.dynamicFields?.interviewDate||'',confirmed:!!c.interviewConfirmedAt,
        archived:!!c.pipelineArchivedAt,active:live,
      });
  }
  for (const j of jobs) {
    const row = base(j),
      n = counts.get(id(j)) || { uploaded: 0, joined: 0, shared: 0 };
    if (j.status === "Open" && !n.uploaded)
      check(row, "No submissions", j.createdAt, j);
    if(historic&&n.first)check(row,'No submissions',j.createdAt,j,n.first);
    const assigned=(j.assignedRecruiters||[]).filter(uid=>!req.scope.createdBy||req.scope.createdBy.$in.some(t=>id(t)===id(uid))).map(uid=>base(j,{createdBy:uid}));
    if(mode!=="alerts")requirements.push({
      assignees:assigned.map(({recruiter,mentor,manager})=>({recruiter,mentor,manager})),
      ...row,
      ...n,
      days: day(j.createdAt, now),
      deadline: iso(j.closureDate),
      priority: j.priority || "Medium",
      remaining: Math.max(0, (j.noOfPositions || 0) - n.joined),
      status: j.status,
    });
  }
  let sourcingUnavailable = false;
  {
    try {
      const list = await require("../models/FollowUp")
        .find({
          requirementId: { $in: ids },
          ...(req.scope.createdBy ? { recruiterId: req.scope.createdBy } : {}),
          status: { $in: historic?["Pending","Overdue","Completed"]:["Pending","Overdue"] },
          dueDate: { $lte: now },
        })
        .select("dueDate dueTime recruiterId requirementId candidateId type status completedAt")
        .lean();
      const names=new Map();
      if(mode!=='alerts'&&list.length){
       const profiles=await require('../models/SourcedCandidate').find({_id:{$in:list.map(f=>f.candidateId)},requirementId:{$in:ids},...(req.scope.createdBy?{recruiterId:req.scope.createdBy}:{})}).select('name').lean();
       for(const c of profiles) names.set(id(c),c.name);
      }
      for (const f of list) {
        const j = byJob.get(id(f.requirementId));
        const start = new Date(f.dueDate);
        if (/^\d\d:\d\d$/.test(f.dueTime || "")) {
          const [h, m] = f.dueTime.split(":").map(Number);
          const d = new Date(+start + 19800000);
          d.setUTCHours(h, m, 0, 0);
          start.setTime(+d - 19800000);
        }
        if (start > now) continue;
        const row = {
          ...base(j, { createdBy: f.recruiterId, _id: f.candidateId }),
          source: true,
          ...(mode==="alerts"?{sourceRecord:id(f)}:{}),
          name: names.get(id(f.candidateId))||f.type,
          followUp: iso(start),
        };
        check(row, "Follow-up", start, j, f.completedAt);
        if (mode === "dashboard") records.push(row);
      }
    } catch {
      sourcingUnavailable = true;
    }
  }
  alerts.sort((a, b) => b.hours - a.hours);
  return { alerts, records, requirements, sourcingUnavailable };
}
module.exports = { report, calendar, Settings, roleLevel };
