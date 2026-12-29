const mongoose = require("mongoose");
const { protect } = require("../middleware/authMiddleware");
const User = require("../models/Users");
const ownerId = () => process.env.ATS_SUPER_ADMIN_ID?.trim();
const isOwner = (u) =>
  !!u &&
  !u.isDisabled &&
  u.designation === "Admin" &&
  /^[a-f0-9]{24}$/.test(ownerId() || "") &&
  String(u._id) === ownerId();
const Grant = mongoose.model(
  "BusinessGrant",
  new mongoose.Schema({
    _id: mongoose.Schema.Types.ObjectId,
    reader: Boolean,
    issuer: String,
    events: [
      { by: mongoose.Schema.Types.ObjectId, at: Date, enabled: Boolean },
    ],
  }),
);
const deny = (res) =>
  res.status(403).json({ message: "Restricted to authorised accounts." });
const wrap = (f) => async (req, res, next) => {
  try {
    res.set("Cache-Control", "private, no-store");
    await f(req, res, next);
  } catch {
    res.status(500).json({ message: "Business access unavailable." });
  }
};
const owner = (req, res, next) => (isOwner(req.user) ? next() : deny(res));
const allowed = async (u) =>
  isOwner(u) ||
  !!(
    u &&
    !u.isDisabled &&
    /^[a-f0-9]{24}$/.test(ownerId() || "") &&
    (await Grant.exists({ _id: u._id, reader: true, issuer: ownerId() }))
  );
const guardAccount = wrap(async (req, res, next) => {
  if (!req.user || req.user.isDisabled) return deny(res);
  const uid = req.params.id.toLowerCase();
  if (
    !isOwner(req.user) &&
    (uid === ownerId() || (await Grant.exists({ _id: uid, reader: true })))
  )
    return deny(res);
  if (req.user.designation !== "Admin") return deny(res);
  if (
    uid === ownerId() &&
    (req.method !== "PUT" ||
      req.body.isDisabled ||
      (req.body.designation && req.body.designation !== "Admin"))
  )
    return deny(res);
  next();
});
const commercial = new Set([
  "agreementPercentage",
  "payoutOption",
  "flatPayAmount",
  "billingDetails",
  "gstNumber",
]);
function clientFields(req, body) {
  if (!isOwner(req.user))
    for (const key of Object.keys(body))
      if (commercial.has(key.split(".")[0]) || key.startsWith("$"))
        delete body[key];
  return body;
}
const Forecast = mongoose.model(
  "BusinessEstimate",
  new mongoose.Schema({
    _id: mongoose.Schema.Types.ObjectId,
    ctc: Number,
    terms: Number,
    history: [
      {
        by: mongoose.Schema.Types.ObjectId,
        at: Date,
        ctc: Number,
        terms: Number,
      },
    ],
  }),
);
function install(app) {
  const r = require("express").Router();
  r.use(protect);
  r.get(
    "/access",
    wrap(async (req, res) =>
      res.json({ owner: isOwner(req.user), read: await allowed(req.user) }),
    ),
  );
  r.get(
    "/grants",
    owner,
    wrap(async (req, res) => {
      const users = await User.find({
        isDisabled: { $ne: true },
        _id: { $ne: ownerId() },
      })
        .select("name designation email")
        .sort({ name: 1 })
        .lean();
      const grants = await Grant.find({ issuer: ownerId() }).lean();
      res.json(
        users.map((u) => ({
          ...u,
          ...grants.find((g) => String(g._id) === String(u._id)),
        })),
      );
    }),
  );
  r.post(
    "/grants/:id",
    owner,
    wrap(async (req, res) => {
      const uid = req.params.id;
      if (
        !/^[a-f0-9]{24}$/.test(uid) ||
        uid === ownerId() ||
        typeof req.body.reader !== "boolean" ||
        !(await User.exists({ _id: uid }))
      )
        return deny(res);
      const reader = req.body.reader;
      await Grant.updateOne(
        { _id: uid },
        {
          $set: { reader, issuer: ownerId() },
          $push: {
            events: { by: req.user._id, at: new Date(), enabled: reader },
          },
        },
        { upsert: true },
      );
      res.json({ reader });
    }),
  );
  r.post(
    "/forecast/:id",
    owner,
    wrap(async (req, res) => {
      const id = req.params.id,
        { ctc, terms } = req.body;
      if (
        !/^[a-f0-9]{24}$/.test(id) ||
        !Number.isFinite(ctc) ||
        ctc <= 0 ||
        ctc > 1e10 ||
        !Number.isInteger(terms) ||
        terms < 0 ||
        terms > 730 ||
        !(await require("../models/CandidatesByJob").exists({
          _id: id,
          status: { $in: ["Joined", "Selected", "Dropped"] },
        }))
      )
        return res
          .status(400)
          .json({ message: "Check annual CTC, terms and candidate status." });
      await Forecast.updateOne(
        { _id: id },
        {
          $set: { ctc, terms },
          $push: { history: { by: req.user._id, at: new Date(), ctc, terms } },
        },
        { upsert: true },
      );
      res.json({ ok: true });
    }),
  );
  r.get(
    "/forecast",
    owner,
    wrap(async (req, res) => {
      const billed = await require("../models/Invoice").distinct(
        "candidates.candidateId",
      );
      const list = await require("../models/CandidatesByJob")
        .find({
          status: { $in: ["Joined", "Selected", "Dropped"] },
          pipelineArchivedAt: null,
          _id: { $nin: billed },
        })
        .select(
          "jobId status joiningDate selectionDate expectedJoiningDate dynamicFields.candidateName dynamicFields.CandidateName dynamicFields.Name",
        )
        .populate({
          path: "jobId",
          select: "title clientId",
          populate: {
            path: "clientId",
            select:
              "companyName +agreementPercentage +payoutOption +flatPayAmount",
          },
        })
        .lean();
      const values = new Map(
        (await Forecast.find().select("ctc terms").lean()).map((x) => [
          String(x._id),
          x,
        ]),
      );
      res.json(
        list.map((c) => {
          const j = c.jobId,
            client = j?.clientId,
            e = values.get(String(c._id));
          const mode = client?.payoutOption || "Agreement Percentage";
          const flat =
            mode === "Agreement Percentage" ? 0 : client?.flatPayAmount;
          const percent = mode === "Flat Pay" ? 0 : client?.agreementPercentage;
          const amount =
            Number.isFinite(flat) &&
            Number.isFinite(percent) &&
            (!percent || e?.ctc) &&
            (flat || percent)
              ? Math.round(flat + ((e?.ctc || 0) * percent) / 100)
              : null;
          const join = c.joiningDate || c.expectedJoiningDate;
          return {
            id: c._id,
            client: client?.companyName,
            job: j?.title,
            candidate:
              c.dynamicFields?.candidateName ||
              c.dynamicFields?.CandidateName ||
              c.dynamicFields?.Name,
            status: c.status,
            join,
            amount,
            ctc: e?.ctc,
            terms: e?.terms,
            expected: join && e ? new Date(+join + e.terms * 86400000) : null,
          };
        }),
      );
    }),
  );
  r.get(
    "/revenue",
    wrap(async (req, res) => {
      if (!(await allowed(req.user))) return deny(res);
      const invoices = await require("../models/Invoice")
        .find()
        .select("invoiceDate invoiceNumber candidates client status")
        .populate("client", "companyName")
        .lean();
      const payments = await require("../models/Payment").aggregate([
        {
          $group: { _id: "$invoiceId", received: { $sum: "$amountReceived" } },
        },
      ]);
      const paid = new Map(payments.map((x) => [String(x._id), x.received]));
      const ids = invoices.flatMap((i) =>
        i.candidates.map((c) => c.candidateId),
      );
      const candidates = await require("../models/CandidatesByJob")
        .find({ _id: { $in: ids } })
        .select("createdBy")
        .populate({
          path: "createdBy",
          select: "name reporter",
          populate: { path: "reporter", select: "name" },
        })
        .lean();
      const people = new Map(
        candidates.map((c) => [String(c._id), c.createdBy]),
      );
      res.json(
        invoices.map((i) => ({
          number: i.invoiceNumber,
          date: i.invoiceDate,
          client: i.client?.companyName,
          status: i.status,
          amount: i.candidates.reduce((n, c) => n + c.amount, 0),
          received: paid.get(String(i._id)) || 0,
          items: i.candidates.map((c) => {
            const u = people.get(String(c.candidateId));
            return {
              recruiter: u?.name || "Unassigned",
              mentor: u?.reporter?.name || "Unassigned",
              amount: c.amount,
            };
          }),
        })),
      );
    }),
  );
  app.use("/api/business", r);
  for (const p of ["invoices", "expenses", "return-invoices", "statements"])
    app.use("/api/" + p, protect, owner, (req, res, next) => {
      res.set("Cache-Control", "private, no-store");
      next();
    });
  app.use("/api/clients", protect, (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    req.financial = isOwner(req.user);
    if (req.method === "DELETE" && !req.financial) return deny(res);
    next();
  });
}
module.exports = {
  install,
  guardAccount,
  isOwner,
  clientFields,
  allowed,
  Grant,
};
