const { stage } = require("./pipelineRules");
const flow = [
  "New",
  "Shortlisted",
  "Profile Shared",
  "Interviewed",
  "Selected",
  "Joined",
];
const tracked = new Set([...flow.slice(0, -1), "Hold", "Not responding"]);
const day = 86400000;
const time = (v) => (v == null ? NaN : new Date(v).getTime());
const ist = (t) => Math.floor((t + 19800000) / day);

// Work from the original upload. Repeated visits count for duration, but a
// candidate can contribute only once to each conversion and each outcome.
function metrics(c, now = new Date(), active = true) {
  const start = time(c.createdAt),
    end = time(now);
  const valid = (t) => Number.isFinite(t) && t >= start && t <= end;
  const events = (c.statusHistory || [])
    .map((h) => ({
      label: h.pipelineLabel || h.status,
      t: time(h.timestamp),
      joined: time(h.joiningDate),
    }))
    .filter((h) => h.label && valid(h.t))
    .sort((a, b) => a.t - b.t);
  const current = stage(c);
  const last = events.at(-1);
  if (current !== last?.label) {
    const t = time(c.pipelineStageAt);
    events.push({
      label: current,
      t: valid(t) && t >= (last?.t ?? start) ? t : null,
    });
  }
  const reached = new Set(["New"]),
    advanced = new Set(),
    skipped = new Set();
  const cycle = new Set(["New"]);
  const visits = new Map();
  let since = start,
    prior = "New",
    selection,
    joining;
  for (const e of events) {
    const next = e.label;
    if (!next || next === prior) continue;
    if (tracked.has(prior) && valid(since) && valid(e.t)) {
      const v = visits.get(prior) || [0, 0];
      v[0]++;
      v[1] += e.t - since;
      visits.set(prior, v);
    }
    if (
      next === "New" &&
      [
        "Rejected",
        "Internal Rejected",
        "Client Rejected",
        "Dropped",
        "Joined",
      ].includes(prior)
    )
      cycle.clear();
    const idx = flow.indexOf(next);
    if (idx > 0) {
      if (cycle.has(flow[idx - 1])) advanced.add(flow[idx - 1]);
      for (let i = 0; i < idx - 1; i++)
        if (cycle.has(flow[i]) && !cycle.has(flow[i + 1])) skipped.add(flow[i]);
    }
    reached.add(next);
    cycle.add(next);
    if (next === "Selected") selection ??= e.t;
    if (next === "Joined")
      joining ??=
        e.joined <= end && ist(e.joined) >= ist(start) ? e.joined : e.t;
    prior = next;
    since = e.t;
  }
  const elapsed = (label, actual, fallback) => {
    if (!reached.has(label)) return null;
    const t = time(actual);
    const chosen =
      ist(t) >= ist(start) &&
      t <= end &&
      (!c.pipelineReopenedAt ||
        !valid(fallback) ||
        fallback >= time(c.pipelineReopenedAt))
        ? t
        : fallback;
    return chosen != null && ist(chosen) >= ist(start) && chosen <= end
      ? ist(chosen) - ist(start)
      : null;
  };
  return {
    reached: [...reached],
    advanced: [...advanced],
    skipped: [...skipped].filter((s) => !advanced.has(s)),
    visits: [...visits].map(([s, [n, ms]]) => [s, n, ms]),
    open: active && tracked.has(prior) ? prior : null,
    age: active && tracked.has(prior) && valid(since) ? end - since : null,
    selection: elapsed("Selected", c.selectionDate, selection),
    joining: elapsed("Joined", c.joiningDate, joining),
  };
}
module.exports = { metrics, flow };
