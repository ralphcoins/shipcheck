const { createHash } = require("node:crypto");

/**
 * A canonical string for a value: object keys sorted, no whitespace. Two runs
 * over the same data produce the same digest, which is what the record cites.
 */
function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
}

function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

function snapshotDigest(snapshot) {
  return sha256(canonical(snapshot));
}

/**
 * Compare the gate results of two runs over the same version. This is what the
 * agent answers "what changed since the last check?" with, and what the record
 * page shows at the top of a re-run.
 */
function diffRuns(previous, current) {
  if (!previous || !Array.isArray(previous.gates)) return null;
  const before = new Map(previous.gates.map((g) => [g.id, g]));
  const resolved = [];
  const regressed = [];
  const stillFailing = [];
  const stillFailingUnchanged = [];
  for (const gate of current.gates) {
    const prior = before.get(gate.id);
    if (!prior) continue;
    if (prior.status === "fail" && gate.status === "pass") resolved.push({ id: gate.id, title: gate.title });
    else if (prior.status === "pass" && gate.status === "fail") regressed.push({ id: gate.id, title: gate.title });
    else if (prior.status === "fail" && gate.status === "fail") {
      const priorKeys = new Set((prior.findings ?? []).map((f) => f.key ?? f.issue ?? ""));
      const currentKeys = new Set((gate.findings ?? []).map((f) => f.key ?? f.issue ?? ""));
      const added = [...currentKeys].filter((k) => k && !priorKeys.has(k));
      const removed = [...priorKeys].filter((k) => k && !currentKeys.has(k));
      stillFailing.push({ id: gate.id, title: gate.title, added, removed });
      if (added.length === 0 && removed.length === 0) stillFailingUnchanged.push(gate.id);
    }
  }
  return {
    since: previous.at ?? null,
    resolved,
    regressed,
    stillFailing,
    unchanged: stillFailingUnchanged,
    changed:
      resolved.length > 0 || regressed.length > 0 || stillFailing.some((g) => g.added.length || g.removed.length),
  };
}

module.exports = { canonical, sha256, snapshotDigest, diffRuns };
