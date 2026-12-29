const mongoose = require("mongoose");
const Candidate = require("../models/CandidatesByJob");
const Job = require("../models/Jobs");
const { sendMail } = require("./emailService");

function windowFor(start, now) {
  const minutes = (+start - now) / 60000;
  if (minutes <= 0 || minutes > 1440) return null;
  return minutes <= 30 ? "30m" : minutes <= 180 ? "3h" : "24h";
}
async function tick(now = Date.now()) {
  const Round = mongoose.model("InterviewRound");
  const due = Round.find({
    state: { $in: ["Scheduled", "Confirmed"] },
    start: { $gt: new Date(now), $lte: new Date(now + 86400000) },
  })
    .select("candidate job start mode round venue sentWindows")
    .lean()
    .cursor();
  for await (const row of due) {
    const key = +row.start + "-" + windowFor(row.start, now);
    if (row.sentWindows?.includes(key)) continue;
    const c = await Candidate.findOne({
      _id: row.candidate,
      jobId: row.job,
      status: "Interviewed",
      pipelineArchivedAt: null,
    })
      .select("dynamicFields.email dynamicFields.Email")
      .lean();
    const email = c?.dynamicFields?.email || c?.dynamicFields?.Email;
    if (
      typeof email !== "string" ||
      !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) ||
      !(await Job.exists({ _id: row.job, status: "Open" }))
    )
      continue;
    const filter = {
      _id: row._id,
      start: row.start,
      state: { $in: ["Scheduled", "Confirmed"] },
    };
    const claim = await Round.updateOne(
      { ...filter, sentWindows: { $ne: key } },
      { $addToSet: { sentWindows: key } },
    );
    if (!claim.modifiedCount) continue;
    try {
      const stamp = row.start.toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
      });
      await sendMail({
        to: email,
        subject: "Interview reminder · Jobs Territory",
        text:
          "Your " +
          row.round +
          " interview is scheduled for " +
          stamp +
          " IST.\n" +
          row.mode +
          " · " +
          (row.venue || "") +
          "\nPlease contact your recruiter if you need to reschedule.",
      });
    } catch {
      console.error("Interview reminder delivery failed", String(row._id), key);
    }
  }
}
function start() {
  if (process.env.INTERVIEW_EMAIL_REMINDERS !== "true") return;
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await tick();
    } catch {
      console.error("Interview reminder check failed");
    } finally {
      running = false;
    }
  }, 60000).unref();
}
module.exports = { start, tick, windowFor };
