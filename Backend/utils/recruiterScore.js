const key = name => name.toLowerCase().replace(/[^a-z0-9]/g, "");
const recruiterField = name => ["atsscore","recruiteratsscore"].includes(key(name));
const assessmentField = name => recruiterField(name) || ["shortlistatsscore","mentoratsscore"].includes(key(name));
function score(value) {
  if (!["string", "number"].includes(typeof value) || !String(value).trim()) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? String(n) : null;
}
function hasScore(fields) {
  return Object.entries(fields || {}).some(([name,value]) => recruiterField(name) &&
    score(typeof value === "string" ? value.trim().replace(/%$/, "") : value) !== null);
}
module.exports = { score, hasScore, assessmentField };
