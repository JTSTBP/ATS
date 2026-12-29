const mongoose = require("mongoose"),
  crypto = require("node:crypto");
const C = require("../models/CandidatesByJob"),
  Job = require("../models/Jobs");
const { calendar, roleLevel } = require("../services/workflowReport");
const { slots, locks, reminder, check } = require("../services/interviews");
const evaluation = require("../services/evaluation");
const id = mongoose.Schema.Types.ObjectId;
const schema = new mongoose.Schema(
  {
    candidate: { type: id, index: true },
    job: id,
    person: String,
    round: String,
    mode: String,
    duration: Number,
    panel: String,
    coordinator: String,
    venue: String,
    prep: String,
    criteria: String,
    guide: String,
    cards: {
      type: [mongoose.Schema.Types.Mixed],
      select: false,
      default: undefined,
    },
    sla: Number,
    state: String,
    changed: Date,
    start: Date,
    options: [Date],
    occupied: [String],
    active: String,
    hash: { type: String, select: false, index: true },
    expires: Date,
    history: [
      {
        at: Date,
        actor: String,
        state: String,
        note: String,
        start: Date,
        ratings: Object,
      },
    ],
    panelConfirmed: Boolean,
    sentWindows: [String],
  },
  { timestamps: true, optimisticConcurrency: true },
);
schema.index({ job: 1, active: 1 });
schema.index(
  { occupied: 1 },
  {
    unique: true,
    partialFilterExpression: { "occupied.0": { $exists: true } },
  },
);
schema.index({ active: 1 }, { unique: true, sparse: true });
const Round = mongoose.model("InterviewRound", schema);
const hash = (s) => crypto.createHash("sha256").update(s).digest("hex");
const clean = (s, n = 250) =>
  typeof s === "string" ? s.trim().slice(0, n) : "";
const text = (s) => {
  const v = clean(s);
  check(v, "Enter panel and coordinator details.");
  return v;
};
const live = (c) => c && !c.pipelineArchivedAt && c.status === "Interviewed";
const wrap = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    const conflict = e.code === 11000 || e.name === "VersionError";
    if (!e.invalid && !conflict) console.error("Interview", e.name, e.code);
    res.status(conflict ? 409 : e.invalid ? 400 : 500).json({
      message: conflict
        ? "Slot taken or record changed. Refresh and choose again."
        : e.invalid
          ? e.message
          : "Interview service unavailable.",
    });
  }
};
function transition(r, state, actor, note, ratings) {
  r.state = state;
  r.changed = new Date();
  r.history.push({
    state,
    actor,
    at: r.changed,
    start: r.start,
    note,
    ratings,
  });
  if (!["Scheduled", "Confirmed"].includes(state)) r.occupied = [];
  if (!["Scheduled", "Choose slot", "Confirmed"].includes(state)) {
    r.hash = undefined;
    r.expires = undefined;
    r.options = [];
  }
  if (
    [
      "Selected",
      "Rejected",
      "Withdrawn",
      "Cancelled",
      "Next round",
      "Additional interview",
    ].includes(state)
  )
    r.active = undefined;
}
function book(r, t, actor, confirmed) {
  check(+t > Date.now(), "This slot has expired.");
  r.start = t;
  r.options = [t];
  r.occupied = locks(r);
  transition(r, confirmed ? "Confirmed" : "Scheduled", actor);
}
const candidateView = (r) => ({
  round: r.round,
  mode: r.mode,
  duration: r.duration,
  state: r.state,
  prep: r.prep,
  venue: r.state === "Choose slot" ? "" : r.venue,
  start: r.start,
  options: r.options.filter((t) => +t > Date.now()),
});
function publicRoutes(router) {
  router.post(
    "/rsvp",
    wrap(async (req, res) => {
      const { token, action, time, reason } = req.body || {};
      check(
        typeof token === "string" && /^[a-f0-9]{64}$/.test(token),
        "Invalid invitation.",
      );
      const r = await Round.findOne({
        hash: hash(token),
        expires: { $gt: new Date() },
      });
      check(
        r &&
          live(
            await C.findById(r.candidate)
              .select("status pipelineArchivedAt")
              .lean(),
          ) &&
          (await Job.exists({ _id: r.job, status: "Open" })),
        "Invitation unavailable or expired.",
      );
      res.set("Cache-Control", "no-store");
      if (!action) return res.json(candidateView(r));
      if (action === "Confirm") {
        check(r.state !== "Confirmed", "Already confirmed.");
        const t = r.options.find((d) => +d === Date.parse(time));
        check(t, "Pick an offered time.");
        slots([t], r.duration, await calendar());
        book(r, t, "Candidate", true);
      } else {
        check(
          ["Reschedule", "Withdrawn"].includes(action) && clean(reason),
          "Provide a reason.",
        );
        transition(r, action, "Candidate", clean(reason));
      }
      await r.save();
      res.json(candidateView(r));
    }),
  );
}
async function rows(req, alerts = false) {
  const jobs = await Job.find(req.jobs)
    .select("title clientId status")
    .populate("clientId", "companyName clientName")
    .lean();
  const map = new Map(jobs.map((j) => [String(j._id), j]));
  const filter = { job: { $in: jobs.map((j) => j._id) } };

  if (req.params.candidate) filter.candidate = req.params.candidate;
  const compact = alerts || req.query?.summary === "1";
  const list = await Round.find(filter)
    .select(
      compact
        ? "candidate job state changed start duration sla createdAt"
        : req.params.candidate
          ? "-occupied -person -sentWindows +cards"
          : "-occupied -person -sentWindows -guide -cards",
    )
    .sort({ createdAt: -1 })
    .lean();
  if (!list.length) return [];
  const query = C.find({
    ...req.scope,
    _id: { $in: list.map((r) => r.candidate) },
  });
  const people = compact
    ? await query
        .select("jobId status pipelineReopenedAt pipelineArchivedAt")
        .lean()
    : await query
        .select(
          "createdBy jobId status pipelineReopenedAt pipelineArchivedAt dynamicFields.candidateName dynamicFields.CandidateName dynamicFields.Name dynamicFields.Email dynamicFields.email dynamicFields.phone dynamicFields.Mobile",
        )
        .populate({
          path: "createdBy",
          select: "name reporter",
          populate: { path: "reporter", select: "name" },
        })
        .lean();
  const lookup = new Map(people.map((c) => [String(c._id), c])),
    cfg = await calendar();
  const seen = new Set();
  return list.flatMap((r) => {
    const c = lookup.get(String(r.candidate)),
      j = map.get(String(r.job));
    if (!c || String(c.jobId) !== String(r.job)) return [];
    const d = c.dynamicFields || {},
      priorCycle = Boolean(
        c.pipelineReopenedAt && r.createdAt < c.pipelineReopenedAt,
      ),
      open = !priorCycle && live(c) && j.status === "Open";
    const latest = !priorCycle && !seen.has(String(r.candidate));
    seen.add(String(r.candidate));
    const timer = open && latest ? reminder(r, cfg) : { task: "", level: 0 };
    return [
      {
        ...(req.params.candidate && !compact ? evaluation.details(r, req) : r),
        ...timer,
        latest,
        priorCycle,
        alert: timer.level >= roleLevel[req.user.designation],
        open,
        name: d.candidateName || d.CandidateName || d.Name || "Candidate",
        email: d.Email || d.email,
        phone: d.phone || d.Mobile,
        requirement: j.title,
        client: j.clientId?.companyName || j.clientId?.clientName,
        recruiter: c.createdBy?.name,
        mentor: c.createdBy?.reporter?.name,
        status: c.status,
      },
    ];
  });
}
async function context(req) {
  check(/^[a-f0-9]{24}$/i.test(req.params.candidate), "Invalid candidate.");
  const c = await C.findOne({ ...req.scope, _id: req.params.candidate });
  const j =
    c &&
    (await Job.findOne({ ...req.jobs, _id: c.jobId }).select(
      "title stages status",
    ));
  check(j, "Candidate unavailable.");
  return { c, j };
}
function routes(router) {
  router.post(
    "/interviews/:candidate/assessment",
    wrap(async (req, res) => {
      const { c, j } = await context(req);
      const b = req.body;
      check(
        live(c) && j.status === "Open" && /^[a-f0-9]{24}$/i.test(b.id),
        "Interview unavailable.",
      );
      const r = await Round.findOne({
        _id: b.id,
        candidate: c._id,
        job: j._id,
        active: String(c._id),
      }).select("+cards");
      check(
        r &&
          ["Awaiting feedback", "Hold"].includes(r.state) &&
          r.__v === b.version,
        "Refresh the interview before reviewing.",
      );
      const card = evaluation.makeCard(r, req.user, b);
      r.cards = [...(r.cards || []), card];
      await r.save();
      res.json({ ok: true });
    }),
  );
  router.post(
    "/compare-finalists",
    wrap(async (req, res) => {
      const ids = req.body.ids;
      check(
        req.lead &&
          Array.isArray(ids) &&
          ids.length >= 2 &&
          ids.length <= 4 &&
          new Set(ids).size === ids.length &&
          ids.every((x) => typeof x === "string" && /^[a-f0-9]{24}$/i.test(x)),
        "Select two to four different candidates as a supervisor.",
      );
      const rows = await C.find({ ...req.scope, _id: { $in: ids } })
        .select(
          "jobId status createdAt screening contactSource pipelineReopenedAt dynamicFields.Name dynamicFields.CandidateName dynamicFields.candidateName",
        )
        .lean();
      check(
        rows.length === ids.length &&
          rows.every((c) => String(c.jobId) === String(rows[0].jobId)),
        "Choose candidates from one accessible requirement.",
      );
      const job = await Job.findOne({ ...req.jobs, _id: rows[0].jobId })
        .select("title")
        .lean();
      check(job, "Requirement unavailable.");
      const rounds = await Round.find({ candidate: { $in: ids }, job: job._id })
        .select("candidate round state panel createdAt +cards history.ratings")
        .sort({ createdAt: -1 })
        .lean();
      res.json({
        title: job.title,
        people: ids.map((id) => {
          const c = rows.find((x) => String(x._id) === id),
            d = c.dynamicFields || {};
          return {
            name: d.candidateName || d.CandidateName || d.Name || "Candidate",
            status: c.status,
            source: c.contactSource,
            screening: (c.screening || []).map(({ question, answer }) => ({
              question,
              answer,
            })),
            days: Math.max(
              0,
              Math.floor(
                (Date.now() - (c.pipelineReopenedAt || c.createdAt)) / 86400000,
              ),
            ),
            rounds: rounds
              .filter(
                (r) =>
                  String(r.candidate) === id &&
                  (!c.pipelineReopenedAt ||
                    r.createdAt >= c.pipelineReopenedAt),
              )
              .map((r) => {
                const { summary, cards, canReview } = evaluation.details(
                  r,
                  req,
                );
                return {
                  round: r.round,
                  state: r.state,
                  summary,
                  blind: canReview,
                  concerns: cards.map((x) => x.concerns).filter(Boolean),
                  ratings: r.history
                    ?.map((h) => h.ratings)
                    .filter(Boolean)
                    .at(-1),
                };
              }),
          };
        }),
      });
    }),
  );
  router.get(
    "/interviews",
    wrap(async (req, res) => res.json(await rows(req))),
  );
  router.get(
    "/interviews/:candidate",
    wrap(async (req, res) => {
      const { c, j } = await context(req);
      res.json({
        job: j,
        open: live(c) && j.status === "Open",
        rounds: await rows(req),
      });
    }),
  );
  router.post(
    "/interviews/:candidate",
    wrap(async (req, res) => {
      const { c, j } = await context(req),
        b = req.body,
        actor = req.user.name || req.user.designation;
      check(
        live(c) && j.status === "Open",
        "Use an open requirement and share the profile first.",
      );
      const key = String(c._id);
      check(
        !b.id || (typeof b.id === "string" && /^[a-f0-9]{24}$/i.test(b.id)),
        "Invalid interview.",
      );
      let r, token;
      if (b.id) {
        r = await Round.findOne({
          _id: b.id,
          candidate: c._id,
          job: j._id,
          active: key,
        });
        check(
          r && r.__v === b.version,
          "Refresh this candidate and try again.",
        );
      } else {
        check(
          ["Schedule", "Offer", "Queue"].includes(b.action),
          "Choose a scheduling action.",
        );
        const last = await Round.findOne({
          candidate: c._id,
          ...(c.pipelineReopenedAt
            ? { createdAt: { $gte: c.pipelineReopenedAt } }
            : {}),
        }).sort({
          createdAt: -1,
        });
        check(
          !last ||
            ["Next round", "Additional interview", "Cancelled"].includes(
              last.state,
            ),
          "Complete the current interview before scheduling another.",
        );
        const email = clean(
          c.dynamicFields?.Email || c.dynamicFields?.email,
        ).toLowerCase();
        r = new Round({
          candidate: c._id,
          job: j._id,
          person: hash(email || key),
          active: key,
        });
      }
      const note = clean(b.note, 2000);
      switch (b.action) {
        case "Queue":
        case "Schedule":
        case "Offer": {
          check(
            !r.state ||
              [
                "Reschedule",
                "Scheduling pending",
                "No-show",
                "Choose slot",
                "Scheduled",
                "Confirmed",
              ].includes(r.state),
            "Cannot schedule this round.",
          );
          const round = text(b.round);
          check(
            !/^profiles? shared$/i.test(round),
            "Enter an interview round.",
          );
          check(
            !r.round || r.round === round,
            "Keep the original round when rescheduling.",
          );
          const stages = j.stages.filter(
            (s) => !/^profile[s]? shared$/i.test(s.name),
          );
          const index = stages.findIndex((s) => s.name === round);
          const done = await Round.distinct("round", {
            ...(c.pipelineReopenedAt
              ? { createdAt: { $gte: c.pipelineReopenedAt } }
              : {}),
            candidate: c._id,
            state: { $in: ["Next round", "Additional interview"] },
          });
          check(
            stages
              .slice(0, index < 0 ? stages.length : index)
              .every((s) => !s.mandatory || done.includes(s.name)),
            "Complete earlier mandatory rounds first.",
          );
          check(
            !done.includes(round),
            "This round is complete. Use a new round name.",
          );
          r.round = round;
          r.coordinator = text(b.coordinator);
          if (b.action === "Queue") {
            check(!r.state, "Already queued.");
            transition(r, "Scheduling pending", actor, note);
            break;
          }
          check(
            ["Phone", "Video", "In person"].includes(b.mode),
            "Choose a mode.",
          );
          Object.assign(r, {
            mode: b.mode,
            duration: b.duration,
            panel: text(b.panel),
            venue: clean(b.venue, 1000),
            prep: clean(b.prep, 1500),
            criteria: clean(b.criteria, 500),
            guide: clean(b.guide ?? stages[index]?.guide, 4000),

            sla: stages[index]?.sla || 12,
            panelConfirmed: false,
          });
          check(
            !r.guide ||
              r.guide.split("\n").length <= evaluation.rubric(r).length,
            "Supply one question per distinct criterion, in order.",
          );
          check(
            r.panel.split(",").some((x) => x.trim()) &&
              r.panel.split(",").length <= 10,
            "Enter 1–10 panel members.",
          );
          check(
            r.mode !== "Video" || /^https:\/\/\S+$/i.test(r.venue),
            "Enter an HTTPS meeting link.",
          );
          check(r.mode !== "In person" || r.venue, "Enter an address.");
          const times = slots(b.times, b.duration, await calendar());
          check(
            b.action === "Offer" || times.length === 1,
            "Choose one time to schedule.",
          );
          if (r.start && r.state !== "Reschedule")
            r.history.push({
              state: "Rescheduled",
              start: r.start,
              actor,
              at: new Date(),
              note,
            });
          r.options = times;
          r.hash = undefined;
          r.expires = undefined;
          r.start = undefined;
          if (b.action === "Schedule") book(r, times[0], actor, false);
          else {
            for (const start of times)
              check(
                !(await Round.exists({
                  _id: { $ne: r._id },
                  occupied: { $in: locks({ ...r.toObject(), start }) },
                })),
                "One of these times is already booked.",
              );
            transition(r, "Choose slot", actor, note);
          }
          break;
        }

        case "Invite":
          check(
            ["Scheduled", "Confirmed", "Choose slot"].includes(r.state),
            "Schedule first.",
          );
          break;
        case "Panel confirmed":
          check(
            ["Scheduled", "Confirmed"].includes(r.state),
            "Schedule first.",
          );
          r.panelConfirmed = true;
          r.history.push({ state: b.action, actor, at: new Date() });
          break;
        case "Confirm":
          check(r.state === "Scheduled", "Schedule first.");
          book(r, r.start, actor, true);
          break;
        case "Cancelled":
        case "Reschedule":
        case "Withdrawn":
          check(note, "Enter a reason.");
          transition(r, b.action, actor, note);
          break;
        case "Attended":
        case "No-show":
          check(
            ["Scheduled", "Confirmed"].includes(r.state) &&
              +r.start <= Date.now(),
            "Record attendance after the interview starts.",
          );
          check(b.action === "Attended" || note, "Enter a reason.");
          transition(
            r,
            b.action === "Attended" ? "Awaiting feedback" : b.action,
            actor,
            note,
          );
          break;
        case "Feedback": {
          check(
            ["Awaiting feedback", "Hold"].includes(r.state) &&
              [
                "Next round",
                "Additional interview",
                "Hold",
                "Selected",
                "Rejected",
                "Awaiting feedback",
              ].includes(b.decision) &&
              note,
            "Record attendance and include feedback.",
          );
          const ratings = {};
          for (const k of (r.criteria || "")
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean)) {
            const v = b.ratings?.[k];
            if (v) {
              check(
                Number.isInteger(v) && v >= 1 && v <= 5,
                "Use ratings from 1 to 5.",
              );
              ratings[k] = v;
            }
          }
          const previous = r.changed;
          transition(r, b.decision, actor, note, ratings);
          if (b.decision === "Awaiting feedback") r.changed = previous;
          break;
        }
        default:
          check(false, "Unknown action.");
      }
      if (["Schedule", "Offer", "Invite"].includes(b.action)) {
        token = crypto.randomBytes(32).toString("hex");
        r.hash = hash(token);
        r.expires = new Date(
          Math.min(Date.now() + 7 * 86400000, +r.options.at(-1)),
        );
        check(+r.expires > Date.now(), "Choose a new time.");
      }
      await Round.init();
      await r.save();
      res.json({ token, expires: r.expires });
    }),
  );
}
module.exports = { publicRoutes, routes, rows };
