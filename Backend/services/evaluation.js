const { check } = require("./interviews");
const scale = [
  "Below requirements",
  "Needs development",
  "Meets requirements",
  "Exceeds requirements",
  "Exceptional",
];
const votes = ["Proceed", "Discuss", "Do not proceed"];
const clean = (x) => (typeof x === "string" ? x.trim() : "");
const lower = (x) => clean(x).toLowerCase();
function rubric(round) {
  const keys = [
    ...new Set((round.criteria || "").split(",").map(clean).filter(Boolean)),
  ];
  if (!keys.length) keys.push("Role fit");
  const questions = (round.guide || "").split("\n").map(clean);
  return keys.map((skill, i) => ({
    skill,
    question:
      questions[i] ||
      "Describe a specific example demonstrating " +
        skill +
        ". What was the outcome?",
  }));
}
function member(round, user) {
  const who = [user.email].map(lower).filter(Boolean);
  return (round.panel || "").split(",").some((s) => who.includes(lower(s)));
}
function makeCard(round, user, body) {
  check(member(round, user), "Only a listed panel member can submit a review.");
  check(
    !round.cards?.some((x) => String(x.reviewer) === String(user._id)),
    "You already submitted this assessment.",
  );
  const guide = rubric(round);
  check(
    votes.includes(body.vote) &&
      Array.isArray(body.answers) &&
      body.answers.length === guide.length,
    "Complete each question and recommendation.",
  );
  const answers = guide.map((q, i) => {
    const a = body.answers[i];
    check(
      Number.isInteger(a?.score) &&
        a.score >= 1 &&
        a.score <= 5 &&
        clean(a.answer) &&
        a.answer.length <= 2000,
      "Every question needs evidence and a rating from 1 to 5.",
    );
    return { ...q, answer: clean(a.answer), score: a.score };
  });
  check(clean(body.concerns).length <= 1000, "Shorten the concerns.");
  return {
    reviewer: user._id,
    name: user.name,
    at: new Date(),
    version: 1,
    scale,
    vote: body.vote,
    concerns: clean(body.concerns),
    answers,
  };
}
function summary(cards) {
  if (!cards.length) return null;
  const counts = votes.map((v) => cards.filter((c) => c.vote === v).length);
  const avg = (a) =>
    Math.round((a.reduce((s, n) => s + n, 0) * 100) / a.length) / 100;
  const skills = cards[0].answers.map(({ skill }, i) => {
    const scores = cards.map((c) => c.answers[i].score);
    return {
      skill,
      mean: avg(scores),
      spread: Math.max(...scores) - Math.min(...scores),
    };
  });
  const majority = counts.findIndex((n) => n > cards.length / 2);
  return {
    count: cards.length,
    skills,
    mean: avg(cards.flatMap((c) => c.answers.map((a) => a.score))),
    lean: votes[majority] || "No majority",
    split:
      counts.filter(Boolean).length > 1 || skills.some((s) => s.spread >= 2),
    counts,
  };
}
function details(r, req) {
  const { cards = [], ...rest } = r;
  const mine = cards.some((c) => String(c.reviewer) === String(req.user._id));
  const canReview =
    member(r, req.user) &&
    !mine &&
    ["Awaiting feedback", "Hold"].includes(r.state);
  const show = !canReview && (req.lead || mine);
  return {
    ...rest,
    guideRows: rubric(r),
    scale,
    votes,
    canReview,
    submitted: cards.length,
    cards: show ? cards : [],
    summary: show ? summary(cards) : null,
  };
}
module.exports = { rubric, member, makeCard, summary, details };
