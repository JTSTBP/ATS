// Hours elapsed since the current stage began. Terminal outcomes have no deadline.
const hours = {
  New: 24,
  Shortlisted: 24,
  "Profile Shared": 48,
  Interviewed: 24,
  Hold: 72,
  "Not responding": 48,
};
const moves = {
  New: ["Shortlisted", "Internal Rejected", "Hold", "Not responding"],
  Shortlisted: ["Profile Shared", "Internal Rejected"],
  "Profile Shared": ["Interviewed", "Client Rejected"],
  Interviewed: ["Selected", "Client Rejected"],
  Selected: ["Joined", "Dropped"],
  Hold: ["New", "Shortlisted", "Internal Rejected"],
  "Not responding": ["New", "Shortlisted", "Internal Rejected"],
};
const closed = ["Internal Rejected", "Client Rejected", "Dropped", "Joined"];
const shared = /^\s*(?:profiles? shared|shared profiles|profile sharing)\s*$/i;
function stage(c) {
  if (c.status === "Interviewed" && shared.test(c.interviewStage))
    return "Profile Shared";
  if (c.status === "Rejected")
    return c.rejectedBy === "Client" ? "Client Rejected" : "Internal Rejected";
  return c.status;
}
function answersFor(candidate, questions = []) {
  if (candidate.screening?.length) return candidate.screening;
  return questions.map((question, i) => ({
    question,
    answer: candidate.dynamicFields?.["question_" + i] || "",
  }));
}
function complete(questions, answers) {
  return (questions || []).every((q) =>
    answers?.some(
      (a) =>
        a.question === q && typeof a.answer === "string" && a.answer.trim(),
    ),
  );
}
function options(c, role) {
  if (c.pipelineArchivedAt || c.lineupApproval?.status === "Rejected")
    return [];
  return (moves[stage(c)] || []).filter(
    (target) =>
      role !== "Recruiter" ||
      ["Hold", "Not responding", "New"].includes(target),
  );
}
function moveBody(c, job, body, user) {
  const { target, reason, date, score, round } = body;
  if (!options(c, user.designation).includes(target))
    throw Error("This move is not available. Refresh the pipeline.");
  const result = { role: String(user._id), status: target };
  if (target === "Shortlisted" || target.endsWith("Rejected")) {
    if (
      !["number","string"].includes(typeof score) ||
      !String(score ?? "").trim() ||
      !Number.isFinite(Number(score)) ||
      score < 0 ||
      score > 100
    )
      throw Error("Enter a score from 0 to 100.");
    result.atsScore = String(score);
  }
  if (target === "Profile Shared" || target === "Interviewed") {
    result.status = "Interviewed";
    if (
      target === "Interviewed" &&
      (typeof round !== "string" || !round.trim() || shared.test(round))
    )
      throw Error("Enter the interview round.");
    result.interviewStage =
      target === "Profile Shared" ? target : round.trim().slice(0, 120);
  }
  if (target === "Joined" || target === "Selected") {
    if (
      typeof date !== "string" ||
      !/^\d{4}-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
    )
      throw Error("Enter a valid date.");
    result[target === "Joined" ? "joiningDate" : "selectionDate"] = date;
  }
  if (target.endsWith("Rejected") || target === "Dropped") {
    if (typeof reason !== "string" || !reason.trim())
      throw Error("Enter a reason.");
    if (target === "Dropped") result.droppedBy = user.designation;
    else {
      result.status = "Rejected";
      result.rejectedBy =
        target === "Client Rejected" ? "Client" : user.designation;
      result.rejectionReason = reason.trim().slice(0, 1000);
    }
    result.comment = reason.trim().slice(0, 1000);
  }
  return result;
}
module.exports = {
  answersFor,
  hours,
  closed,
  stage,
  complete,
  options,
  moveBody,
};
