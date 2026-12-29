const DAY = 86400000,
  H = 3600000,
  IST = 19800000;
const defaults = {
  start: 9,
  end: 18,
  holidays: [],
  limits: {
    New: [4, 8, 24],
    Shortlisted: [4, 8, 24],
    "Profile Shared": [24, 48, 72],
    Interviewed: [12, 24, 48],
    "Follow-up": [4, 8, 24],
    "No submissions": [24, 48, 72],
    Hold: [48, 72, 96],
    "Not responding": [24, 48, 72],
  },
};
function validLimits(value, partial = false) {
  if (!value || typeof value !== "object") return false;
  return (partial ? Object.keys(value) : Object.keys(defaults.limits)).every(
    (k) => {
      const a = value[k];
      return (
        Object.hasOwn(defaults.limits, k) &&
        Array.isArray(a) &&
        a.length === 3 &&
        a.every(
          (n, i) =>
            Number.isInteger(n) && n > 0 && n <= 8760 && (!i || n > a[i - 1]),
        )
      );
    },
  );
}
function validCalendar(x) {
  return (
    x &&
    Number.isInteger(x.start) &&
    Number.isInteger(x.end) &&
    x.start >= 0 &&
    x.end <= 24 &&
    x.start < x.end &&
    Array.isArray(x.holidays) &&
    x.holidays.length <= 366 &&
    x.holidays.every(
      (d) =>
        typeof d === "string" &&
        /^\d{4}-\d\d-\d\d$/.test(d) &&
        Number.isFinite(Date.parse(d)) &&
        new Date(d).toISOString().slice(0, 10) === d,
    ) &&
    validLimits(x.limits)
  );
}
function workHours(start, end, config = defaults) {
  const a = +new Date(start) + IST,
    b = +new Date(end) + IST;
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return 0;
  const first = Math.floor(a / DAY),
    last = Math.floor(b / DAY);
  const overlap = (d) =>
    Math.max(
      0,
      Math.min(b, d * DAY + config.end * H) -
        Math.max(a, d * DAY + config.start * H),
    ) / H;
  const sunday = (d) => (d + 4) % 7 === 0;
  const part = (d) => (sunday(d) ? 0 : overlap(d));
  let hours = part(first);
  if (last > first) hours += part(last);
  if (last > first + 1) {
    const sundays =
      Math.floor((last - 1 + 4) / 7) - Math.floor((first + 4) / 7);
    hours += (last - first - 1 - sundays) * (config.end - config.start);
  }
  for (const iso of new Set(config.holidays)) {
    const d = Date.parse(iso) / DAY;
    if (d >= first && d <= last) hours -= part(d);
  }
  return Math.max(0, hours);
}
function level(kind, start, end, config, overrides) {
  const limits = overrides?.[kind] || config.limits[kind] || [];
  const elapsed = workHours(start, end, config);
  return limits.filter((limit) => elapsed >= limit).length;
}
function rules(job) {
  return (job.screeningQuestions || []).map((q, i) => ({
    question: q,
    required: true,
    type: "Text",
    ...(job.screeningRules?.[i]?.question === q ? job.screeningRules[i] : {}),
  }));
}
function missing(job, answers) {
  return rules(job).filter((r) => {
    const v = String(
      answers.find((a) => a.question === r.question)?.answer ?? "",
    ).trim();
    if (!v) return r.required !== false;
    return (
      v.length > 1500 ||
      (r.type === "Number" && !Number.isFinite(Number(v))) ||
      (r.type === "Yes/No" && !["Yes", "No"].includes(v)) ||
      (r.type === "Choice" && !r.options?.includes(v))
    );
  });
}
module.exports = {
  defaults,
  validLimits,
  validCalendar,
  workHours,
  level,
  rules,
  missing,
};
