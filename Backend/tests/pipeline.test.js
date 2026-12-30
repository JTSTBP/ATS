const test = require("node:test");
const assert = require("node:assert/strict");
const {
  stage,
  options,
  moveBody,
  complete,
  answersFor,
  hours,
} = require("../services/pipelineRules");

test("internal and client rejections stay distinct and profile sharing uses the existing stage", () => {
  assert.equal(
    stage({ status: "Rejected", rejectedBy: "Mentor" }),
    "Internal Rejected",
  );
  assert.equal(
    stage({ status: "Rejected", rejectedBy: "Client" }),
    "Client Rejected",
  );
  assert.equal(
    stage({ status: "Interviewed", interviewStage: "Profile Shared" }),
    "Profile Shared",
  );
  assert.equal(hours["Profile Shared"], 48);
  assert.equal(hours.Joined, undefined);
});
test("recruiters cannot approve, share, reject, or skip ahead", () => {
  for (const status of ["New", "Shortlisted", "Interviewed", "Selected"]) {
    for (const target of [
      "Shortlisted",
      "Profile Shared",
      "Client Rejected",
      "Joined",
      "Selected",
    ]) {
      assert.throws(() =>
        moveBody(
          { status },
          {},
          { target, score: "90" },
          { designation: "Recruiter" },
        ),
      );
    }
  }
  assert.deepEqual(
    options({ status: "New", lineupApproval: { status: "Rejected" } }, "Admin"),
    [],
  );
  assert.deepEqual(
    options({ status: "Joined", pipelineArchivedAt: new Date() }, "Manager"),
    [],
  );
});
test("screening retains legacy recruiter answers and binds them to question text", () => {
  const fields = { dynamicFields: { question_0: "yes", question_1: "  " } };
  const questions = ["Notice served?", "Start date?"];
  const answers = answersFor(fields, questions);
  assert.equal(complete(questions, answers), false);
  assert.equal(complete([questions[0]], answers), true);
  assert.equal(complete(["Changed question"], answers), false);
  assert.equal(complete([], []), true);
});
test("move validation preserves status values, identity and required fields", () => {
  const u = { designation: "Mentor", _id: "mentor" };
  const move = (status, target, extra = {}) =>
    moveBody({ status }, {}, { target, ...extra }, u);
  assert.throws(() => move("New", "Shortlisted", { score: 120 }));
  assert.throws(() => move("New", "Selected"));
  assert.throws(() => move("New", "Internal Rejected", {score: 80}));
  assert.throws(() => move("New", "Internal Rejected", {reason:"Skills"}));
  assert.throws(() => move("Interviewed", "Client Rejected", {reason:"Skills",score:" "}));
  assert.equal(move("New", "Internal Rejected", {reason:"Skills",score:0}).atsScore,"0");
  assert.throws(() => move("Selected", "Joined", { date: "2026-02-31" }));
  assert.equal(
    move("New", "Shortlisted", { score: 0, role: "other" }).role,
    "mentor",
  );
  assert.equal(move("Shortlisted", "Profile Shared").status, "Interviewed");
  assert.equal(
    move("Interviewed", "Client Rejected", { reason: "Skills",score:70 }).rejectedBy,
    "Client",
  );
});
