const test = require("node:test");
const assert = require("node:assert/strict");
const { slots, locks, reminder } = require("../services/interviews");
const { defaults } = require("../services/workflow");
const now = Date.parse("2026-12-07T09:00+05:30");
const time = (n) => new Date(now + n * 60000);
test("IST calendar excludes Sundays, holidays, overlapping and past times", () => {
  assert.equal(slots([time(30), time(60)], 30, defaults, now).length, 2);
  for (const t of [[time(-30)], [time(30), time(31)], [time(6 * 1440)]])
    assert.throws(() => slots(t, 30, defaults, now));
  assert.throws(() =>
    slots([time(30)], 30, { ...defaults, holidays: ["2026-12-07"] }, now),
  );
});
test("adjacent slots allowed, shared participants conflict", () => {
  const row = { duration: 30, panel: "A, B", person: "1", start: time(0) };
  const clash = (other) =>
    locks({ ...row, ...other }).some((k) => locks(row).includes(k));
  assert.ok(clash({ person: "2", panel: "b", start: time(29) }));
  assert.ok(clash({ panel: "C" }));
  assert.ok(!clash({ start: time(30) }));
});
test("confirmation, attendance and working-hour thresholds", () => {
  const r = {
    state: "Scheduled",
    start: time(30),
    duration: 30,
    changed: time(0),
  };
  assert.equal(reminder(r, defaults, now).level, 3);
  assert.equal(reminder(r, defaults, +time(75)).level, 1);
  assert.equal(reminder(r, defaults, +time(240)).level, 3);
  assert.equal(
    reminder({ ...r, state: "Scheduling pending" }, defaults, +time(480)).level,
    2,
  );
  assert.equal(
    reminder({ ...r, state: "Awaiting feedback", sla: 2 }, defaults, +time(480))
      .level,
    3,
  );
  assert.equal(
    reminder({ ...r, state: "Selected" }, defaults, +time(480)).level,
    0,
  );
});
