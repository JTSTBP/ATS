const router = require("express").Router();
const R = require("../services/recovery"),
  B = require("../services/recoveryBackup");
const C = require("../models/CandidatesByJob"),
  Source = require("../models/SourcedCandidate");
const { protect } = require("../middleware/authMiddleware");
const path = require("node:path");
let running = false,
  last = "";
async function backup(user) {
  if (running) return;
  running = true;
  try {
    const dbs = { primary: C.db.db };
    if (Source.db !== C.db) {
      R.check(Source.db.readyState === 1, "Sourcing offline");
      dbs.sourcing = Source.db.db;
    }
    const storage = require("../config/s3Config");
    const cloud = storage.hasCredentials
      ? {
          s3: storage.s3,
          Bucket: storage.hasR2Credentials
            ? process.env.R2_BUCKET_NAME
            : process.env.AWS_S3_BUCKET_NAME,
        }
      : null;
    const result = await B.save(dbs, {
      uploads: path.resolve(__dirname, "../uploads"),
      cloud,
    });
    last =
      "Verified " +
      result.name +
      " · " +
      result.documents +
      " documents · " +
      result.files +
      " files";
    await R.audit("candidate", user, "Backup verified", null, result.name);
  } catch {
    last =
      "Backup failed. Check both databases, storage permissions and available disk space.";
  } finally {
    running = false;
  }
}
router.start = () => {
  if (!B.config() || process.env.ATS_DAILY_BACKUP !== "true") return;
  const check = async () => {
    const latest = (await B.list())[0];
    if (!latest || Date.now() - Number(latest.split("-")[1]) >= 86400000)
      await backup({ name: "Daily schedule" });
  };
  const run = () =>
    check().catch(() => {
      last = "Unable to check backup storage.";
    });
  setTimeout(run, 60000).unref();
  setInterval(run, 3600000).unref();
};
router.use(protect, R.handle(R.scope));
router.post("/reopen/:id", R.handle(R.reopen));
router.use((req, res, next) =>
  R.isOwner(req.user) ? next() : res.sendStatus(403),
);
router.get(
  "/settings",
  R.handle(async (req, res) => {
    res.json({
      days: (await R.settings()).days,
      configured: !!B.config(),
      daily: !!B.config() && process.env.ATS_DAILY_BACKUP === "true",
      running,
      last,
      files: await B.list(),
    });
  }),
);
router.post(
  "/settings",
  R.handle(async (req, res) => {
    const { days } = req.body;
    R.check(
      Number.isInteger(days) && days >= 0 && days <= 3650,
      "Enter 0–3650 days.",
      400,
    );
    await R.policy().updateOne(
      { _id: "retention" },
      { $set: { days }, $push: { history: { days, ...R.actor(req.user) } } },
      { upsert: true },
    );
    await R.audit(
      "candidate",
      req.user,
      "Retention changed",
      null,
      String(days) + " days",
    );
    res.json({ ok: true });
  }),
);
router.post(
  "/backup",
  R.handle(async (req, res) => {
    R.check(
      B.config() && !running,
      "Check backup configuration and running jobs.",
    );
    void backup(req.user);
    res.status(202).json({ ok: true });
  }),
);
router.post(
  "/verify",
  R.handle(async (req, res) => {
    R.check(typeof req.body.name === "string", "Select an archive.", 400);
    const stats = await B.read(req.body.name);
    await R.audit(
      "candidate",
      req.user,
      "Verified archive",
      null,
      req.body.name,
    );
    res.json(stats);
  }),
);
router.get(
  "/list",
  R.handle(async (req, res) => {
    const kind = req.query.kind === "source" ? "source" : "candidate",
      view = req.query.view;
    const days = (await R.settings()).days;
    const cutoff = days ? new Date(Date.now() - days * 86400000) : null;
    const page = Math.max(
      0,
      Math.min(100000, Number.parseInt(req.query.page) || 0),
    );
    const search = String(req.query.search || "")
      .trim()
      .slice(0, 80);
    const filter = { kind };
    if (view === "records") filter.field = "record";
    if (view === "versions") filter.field = { $ne: "record" };
    if (view === "review" && !cutoff) return res.json({ days, rows: [] });
    if (view === "review") filter.at = { $lte: cutoff };
    const audit = view === "audit";
    if (search)
      filter[audit ? "by" : "label"] = {
        $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        $options: "i",
      };
    const collection = audit ? R.log(kind) : R.vault(kind);
    const items = await collection
      .find(filter, { projection: { record: 0, value: 0 } })
      .sort({ at: -1, _id: -1 })
      .skip(page * 40)
      .limit(41)
      .toArray();
    const jobs = await require("../models/Jobs")
      .find({ _id: { $in: items.map((x) => x.job).filter(Boolean) } })
      .select("title")
      .lean();
    res.json({
      days,
      more: items.length > 40,
      rows: items
        .slice(0, 40)
        .map((x) => ({
          ...x,
          jobTitle: jobs.find((j) => String(j._id) === String(x.job))?.title,
        })),
    });
  }),
);
router.post(
  "/:kind/:key/:action",
  R.handle(async (req, res) => {
    const { kind, key, action } = req.params,
      reason = String(req.body.reason || "")
        .trim()
        .slice(0, 500);
    R.check(
      ["candidate", "source"].includes(kind) &&
        R.valid(key) &&
        ["restore", "purge"].includes(action) &&
        reason,
      "Check action and enter a reason.",
      400,
    );
    if (action === "purge")
      R.check(req.body.confirm === "PURGE", "Type PURGE to confirm.", 400);
    await R.restore(kind, R.id(key), req.user, reason, action === "purge");
    res.json({ ok: true });
  }),
);
module.exports = router;
