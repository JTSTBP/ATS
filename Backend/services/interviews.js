const { workHours } = require("./workflow");
const minute = 60000;
function check(ok, message) {
  if (!ok) throw Object.assign(new Error(message), { invalid: true });
}
function slots(values, duration, cfg, now = Date.now()) {
  check(
    Array.isArray(values) && values.length && values.length <= 10,
    "Choose 1–10 times.",
  );
  check(
    Number.isInteger(duration) && duration >= 5 && duration <= 240,
    "Duration must be 5–240 minutes.",
  );
  const times = values.map((x) => Date.parse(x)).sort((a, b) => a - b);
  for (const [i, t] of times.entries()) {
    check(
      t > now && t % minute === 0 && t < now + 366 * 86400000,
      "Choose future times within one year.",
    );
    check(
      !i || t - times[i - 1] >= duration * minute,
      "Options must not overlap.",
    );
    const local = new Date(t + 19800000);
    check(
      local.getUTCDay() !== 0 &&
        !cfg.holidays.includes(local.toISOString().slice(0, 10)) &&
        local.getUTCHours() * 60 + local.getUTCMinutes() + duration <= 1440,
      "Avoid Sundays, holidays and overnight slots.",
    );
  }
  return times.map((t) => new Date(t));
}
// An atomic unique index on occupied minutes protects simultaneous bookings.
function locks(row) {
  const resources = [
    "candidate:" + row.person,
    ...row.panel
      .split(",")
      .map((x) => x.trim().toLowerCase().replace(/\s+/g, " "))
      .filter(Boolean)
      .map((x) => "panel:" + x),
  ];
  return resources.flatMap((key) =>
    Array.from(
      { length: row.duration },
      (_, i) => key + ":" + (+new Date(row.start) / minute + i),
    ),
  );
}
function reminder(r, cfg, now = Date.now()) {
  let task = r.state,
    age = workHours(r.changed, now, cfg),
    limits = [4, 8, 24];
  if (["Next round", "Additional interview"].includes(task))
    limits = [8, 16, 24];
  else if (task === "Awaiting feedback" || task === "Hold") {
    const n = r.sla || 12;
    limits = [n, 2 * n, 4 * n];
  } else if (["Scheduled", "Confirmed"].includes(task)) {
    const left = (+new Date(r.start) - now) / minute;
    if (left <= -r.duration) {
      age = (-left - r.duration) / 60;
      limits = [0.25, 1, 3];
      task = "Check attendance";
    } else if (left <= 0) return { task: "In progress", level: 0 };
    else {
      const when =
        left <= 30
          ? "30 min"
          : left <= 180
            ? "3 h"
            : left <= 1440
              ? "24 h"
              : "";
      if (task === "Confirmed")
        return {
          task: when ? "Upcoming · " + when : "Confirmed",
          level: when ? 1 : 0,
        };
      return {
        task: "Confirm attendance" + (when ? " · " + when : ""),
        level: left <= 30 ? 3 : age >= 4 ? 2 : age >= 2 || when ? 1 : 0,
      };
    }
  } else if (
    !["Scheduling pending", "Reschedule", "Choose slot", "No-show"].includes(
      task,
    )
  )
    return { task: "", level: 0 };
  return {
    task,
    level: limits.filter((x) => age >= x).length,
    elapsed: Math.floor(age * 10) / 10,
  };
}
module.exports = { slots, locks, reminder, check };
