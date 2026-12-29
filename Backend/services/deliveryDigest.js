const mongoose = require("mongoose");
const User = require("../models/Users");
const teamScope = require("./teamScope");
const { iso, sum, shift } = require("./delivery");
const { calendar } = require("./workflowReport");
const { overview } = require("../routes/Delivery");
const DeliveryDigest = mongoose.model(
  "DeliveryDigest",
  new mongoose.Schema({ _id: String, sentAt: Date, failedAt: Date }),
);
function render(data) {
  const { targets, requirements, tasks, feedback, today } = data;
  return [
    "Recruitment summary · " + today,
    "Due tasks · " + tasks.filter((t) => t.Due <= today).length,
    "Open client feedback · " + feedback.length,
    "Critical requirements · " +
      requirements.filter((r) => r.Health === "Critical").length,
    "Selections · " +
      sum(targets, "Selections") +
      " of " +
      sum(targets, "Target"),
    "Remaining working days · " + (targets[0]?.["Working days left"] ?? "—"),
    ...targets.map(
      (t) =>
        t.Recruiter +
        " · " +
        t.Uploads +
        " uploads · " +
        t.Selections +
        "/" +
        t.Target +
        " selections",
    ),
    "Open your ATS dashboard to review actions.",
  ].join("\n");
}
async function summaries(data, user, today, holidays) {
  const parts = [render(data)];
  let previous = shift(today, -1);
  while (new Date(previous).getUTCDay() === 0 || holidays.includes(previous))
    previous = shift(previous, -1);
  const change = previous.slice(0, 7) !== today.slice(0, 7);
  const monday = shift(today, 1 - new Date(today).getUTCDay());
  const week = previous < monday;
  if (!change && !week) return parts.join("\n");
  const prior =
    change || shift(monday, -7).slice(0, 7) !== today.slice(0, 7)
      ? await overview(
          await teamScope({
            user,
            query: { month: shift(today.slice(0, 7) + "-01", -1).slice(0, 7) },
          }),
        )
      : null;
  if (change && prior)
    parts.push(
      "Previous month · " +
        prior.month +
        " · " +
        sum(prior.targets, "Selections") +
        " selections · " +
        sum(prior.targets, "Joined") +
        " joined · " +
        sum(prior.targets, "Target") +
        " target",
    );
  if (week) {
    const days = [...data.daily, ...(prior?.daily || [])].filter(
      (d) => d.Date >= shift(monday, -7) && d.Date < monday,
    );
    parts.push(
      "Previous week · " +
        sum(days, "Uploads") +
        " uploads · " +
        sum(days, "Approved") +
        " approved · " +
        sum(days, "Corrections") +
        " corrected profiles",
    );
  }
  return parts.join("\n\n");
}
async function tick(now = new Date()) {
  const local = new Date(+now + 19800000),
    today = iso(now);
  if (
    local.getUTCHours() !== 9 ||
    local.getUTCDay() === 0 ||
    (await calendar()).holidays.includes(today)
  )
    return;
  const ids = (process.env.ATS_DIGEST_USER_IDS || "")
    .split(",")
    .map((x) => x.trim())
    .filter((x) => /^[a-f0-9]{24}$/.test(x));
  const recipients = await User.find({
    _id: { $in: ids },
    isDisabled: { $ne: true },
    designation: { $in: ["Admin", "Manager", "Recruiter", "Mentor"] },
  })
    .select("designation name email")
    .lean();
  for (const user of recipients) {
    const key = today + "-" + user._id;
    try {
      const claim = await DeliveryDigest.updateOne(
        { _id: key },
        { $setOnInsert: { _id: key } },
        { upsert: true },
      );
      if (!claim.upsertedCount) continue;
      const data = await overview(await teamScope({ user, query: {} }));
      await require("./emailService").sendMail({
        to: user.email,
        subject: "Recruitment summary · " + today,
        text: await summaries(data, user, today, (await calendar()).holidays),
      });
      await DeliveryDigest.updateOne(
        { _id: key },
        { $set: { sentAt: new Date() } },
      );
    } catch {
      await DeliveryDigest.updateOne(
        { _id: key },
        { $set: { failedAt: new Date() } },
      );
    }
  }
}
function start() {
  if (!process.env.ATS_DIGEST_USER_IDS) return;
  setInterval(
    () => tick().catch(() => console.error("Delivery digest unavailable")),
    300000,
  ).unref();
}
module.exports = { start, render, tick, summaries };
