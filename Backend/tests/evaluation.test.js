const test = require("node:test");
const assert = require("node:assert/strict");
const {
  makeCard,
  summary,
  details,
  rubric,
} = require("../services/evaluation");
const user = { _id: "1", name: "One", email: "one@example.invalid" };
const second = { _id: "2", name: "Two", email: "two@example.invalid" };
const r = {
  panel: "one@example.invalid, two@example.invalid",
  state: "Awaiting feedback",
  criteria: "Analysis, Delivery",
  guide: "How did you decide?\nWhat changed?",
};
const body = {
  vote: "Proceed",
  answers: [
    { score: 4, answer: "Explained tradeoffs" },
    { score: 5, answer: "Delivered on time" },
  ],
};
test("a guide captures skill, question and scale at submission", () => {
  const card = makeCard(r, user, body);
  assert.equal(card.answers[1].question, "What changed?");
  assert.equal(card.scale[card.answers[1].score - 1], "Exceptional");
  assert.equal(card.version, 1);
  assert.equal(rubric({})[0].skill, "Role fit");
  assert.equal(summary([]), null);
});
test("only identified reviewers with complete scores and evidence may submit once", () => {
  for (const b of [
    { vote: "Other" },
    { answers: [] },
    { answers: [{ score: 6, answer: "x" }, body.answers[1]] },
    { answers: [{ score: 1, answer: " " }, body.answers[1]] },
  ])
    assert.throws(() => makeCard(r, user, { ...body, ...b }));
  assert.throws(() => makeCard(r, { name: "Another" }, body));
  assert.throws(() =>
    makeCard(r, { name: user.email, email: "other@example.invalid" }, body),
  );
  assert.throws(() =>
    makeCard({ ...r, cards: [makeCard(r, user, body)] }, user, body),
  );
});
test("blind reviews and split panel results", () => {
  const cards = [makeCard(r, user, body)];
  const pending = details({ ...r, cards }, { user: second, lead: true });
  assert.equal(pending.summary, null);
  assert.deepEqual(pending.cards, []);
  cards.push(
    makeCard(r, second, {
      ...body,
      vote: "Discuss",
      answers: [{ score: 2, answer: "Limited detail" }, body.answers[1]],
    }),
  );
  const result = details({ ...r, cards }, { user: second }).summary;
  assert.equal(result.mean, 4);
  assert.equal(result.lean, "No majority");
  assert.equal(result.split, true);
  assert.equal(result.skills[0].spread, 2);
  assert.equal(
    details({ ...r, cards }, { user: { _id: "3" } }).cards.length,
    0,
  );
});
