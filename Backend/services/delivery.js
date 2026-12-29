const day = 86400000;
const iso = (t) =>
  t ? new Date(+new Date(t) + 19800000).toISOString().slice(0, 10) : "";
const days = (a, b) => Math.floor((Date.parse(b) - Date.parse(a)) / day);
const shift = (d, n) =>
  new Date(Date.parse(d) + n * day).toISOString().slice(0, 10);
const sum = (rows, k) => rows.reduce((n, r) => n + (r[k] || 0), 0);
function working(month, today, cfg) {
  const start = month + "-01";
  let total = 0,
    left = 0;
  for (let d = start; d.startsWith(month); d = shift(d, 1)) {
    if (!new Date(d).getUTCDay() || cfg.holidays.includes(d)) continue;
    total++;
    if (d >= today) left++;
  }
  return { total, left };
}
function metrics(person, rows, month, goal, calendar, today) {
  const { total, left } = working(month, today, calendar);
  const inMonth = (t) => iso(t).startsWith(month);
  const event = (c, label) =>
    c.statusHistory?.find((h) => (h.pipelineLabel || h.status) === label)
      ?.timestamp;
  const count = (label) => rows.filter((c) => inMonth(event(c, label))).length;
  const selected = (c) => c.selectionDate || event(c, "Selected");
  const uploads = rows.filter((c) => inMonth(c.createdAt));
  const selects = rows.filter((c) => inMonth(selected(c))).length;
  const rejected = uploads.filter(
    (c) => c.status === "Rejected" && c.rejectedBy !== "Client",
  );
  const approved = uploads.filter(
    (c) =>
      event(c, "Shortlisted") ||
      ["Shortlisted", "Interviewed", "Selected", "Joined"].includes(c.status),
  ).length;
  const remaining = Math.max(0, goal - selects);
  const historic = rows.filter((c) => {
    const age = days(iso(c.createdAt), month + "-01");
    return age >= 30 && age <= 120;
  });
  const converted = historic.filter(
    (c) => selected(c) && iso(selected(c)) < month + "-01",
  ).length;
  const daily = !remaining
    ? 0
    : converted && left
      ? Math.ceil((remaining * historic.length) / converted / left)
      : null;
  return {
    id: String(person._id),
    Recruiter: person.name,
    Target: goal,
    Uploads: uploads.length,
    Approved: approved,
    "Internal rejected": rejected.length,
    Shared: count("Profile Shared"),
    Selections: selects,
    Joined: rows.filter((c) => inMonth(c.joiningDate || event(c, "Joined")))
      .length,
    Remaining: remaining,
    Achievement: Math.round((selects * 100) / goal) + "%",
    Forecast:
      total > left ? Math.round((selects * total) / (total - left)) : null,
    "Working days left": left,
    "Uploads per day": daily,
    "Conversion sample": historic.length,
  };
}
function health(j, rows, plan, today) {
  const age = Math.max(
    0,
    days(iso(j.createdAt), today) -
      (plan.pausedDays || 0) -
      (plan.paused ? days(plan.paused, today) : 0),
  );
  const filled = rows.filter((c) =>
    ["Joined", "Selected"].includes(c.status),
  ).length;
  const need = Math.max(0, (j.noOfPositions || 1) - filled);
  const shared = rows.filter(
    (c) =>
      ["Interviewed", "Selected", "Joined"].includes(c.status) ||
      c.statusHistory?.some((h) => h.pipelineLabel === "Profile Shared"),
  ).length;
  const due = plan.deadline || iso(j.closureDate);
  const left = due ? days(today, due) : 30 - age;
  const active = rows.filter(
    (c) => c.status === "Interviewed" && !c.pipelineArchivedAt,
  ).length;
  const state = plan.paused
    ? "Paused"
    : j.status !== "Open"
      ? j.status
      : !need
        ? "Target met"
        : left <= 3
          ? "Critical"
          : !shared && age >= 3
            ? "Inactive"
            : active < need && left <= 10
              ? "At risk"
              : active < need
                ? "Attention"
                : "Healthy";
  return {
    id: String(j._id),
    Requirement: j.title,
    Client: j.clientId?.companyName,
    Health: state,
    "Active days": age,
    "Days left": left,
    Positions: j.noOfPositions || 1,
    Shared: shared,
    "Active profiles": active,
    Remaining: need,
    "Profile shortfall": Math.max(0, need - active),
    Action:
      !need || plan.paused || j.status !== "Open"
        ? "Review status"
        : active < need
          ? "Prioritise sourcing"
          : "Collect feedback",
  };
}
function milestones(date, period = 90) {
  return [
    [-30, "Confirm resignation"],
    [-15, "Review notice period"],
    [-7, "Confirm intent"],
    [-3, "Check documents"],
    [-1, "Final confirmation"],
    [0, "Confirm joining"],
    [7, "Check satisfaction"],
    [30, "Review retention"],
    [period, "Review replacement period"],
  ].map(([n, title]) => ({ title, due: shift(date, n) }));
}
module.exports = { iso, days, shift, metrics, health, milestones, sum };
