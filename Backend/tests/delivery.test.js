const test = require("node:test");
const assert = require("node:assert/strict");
const { metrics, health, iso, milestones } = require("../services/delivery");
const { defaults } = require("../services/workflow");
test("credit selections to selection month, account for Sunday and holidays in IST", () => {
  const r = metrics(
    { _id: "a", name: "Test" },
    [
      {
        createdAt: new Date("2026-10-10"),
        selectionDate: new Date("2026-11-30T20:00Z"),
      },
    ],
    "2026-12",
    5,
    { ...defaults, holidays: ["2026-12-31"] },
    "2026-12-27",
  );
  assert.equal(r.Selections, 1);
  assert.equal(r.Uploads, 0);
  assert.equal(r["Working days left"], 3);
  assert.equal(r["Uploads per day"], null);
  assert.equal(iso("2026-11-30T20:00Z"), "2026-12-01");
});
test("pauses reduce active requirement age and do not count twice", () => {
  const r = health(
    { createdAt: "2026-12-01", status: "Open", noOfPositions: 3 },
    [{ status: "Joined" }],
    { paused: "2026-12-15", pausedDays: 2 },
    "2026-12-21",
  );
  assert.equal(r.Health, "Paused");
  assert.equal(r["Active days"], 12);
  assert.equal(r.Remaining, 2);
  assert.equal(milestones("2026-12-15", 60).at(-1).due, "2027-02-13");
});
test("business access fails closed and ignores admin flags and submitted client fees", () => {
  const { isOwner, clientFields } = require("../services/businessAccess");
  const id = "a".repeat(24),
    u = { designation: "Admin", _id: id };
  const before = process.env.ATS_SUPER_ADMIN_ID;
  try {
    delete process.env.ATS_SUPER_ADMIN_ID;
    assert.equal(isOwner(u), false);
    process.env.ATS_SUPER_ADMIN_ID = id;
    assert.equal(isOwner(u), true);
    for (const other of [
      { ...u, isDisabled: true },
      { ...u, _id: "b".repeat(24), isAdmin: true },
      { ...u, designation: "Recruiter" },
    ]) {
      assert.equal(isOwner(other), false);
      assert.deepEqual(
        clientFields(
          { user: other },
          {
            companyName: "Test",
            agreementPercentage: 5,
            flatPayAmount: 1,
            "billingDetails.0.address": "test",
          },
        ),
        { companyName: "Test" },
      );
    }
  } finally {
    if (before) process.env.ATS_SUPER_ADMIN_ID = before;
    else delete process.env.ATS_SUPER_ADMIN_ID;
  }
});
