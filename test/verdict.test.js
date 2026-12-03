const test = require("node:test");
const assert = require("node:assert/strict");
const { computeVerdict } = require("../src/core/verdict");

const gate = (id, status, severity = "medium") => ({ id, title: id, status, severity });

test("a failed high gate blocks the release", () => {
  const verdict = computeVerdict([gate("blockers", "fail", "high"), gate("unassigned", "pass")]);
  assert.equal(verdict.state, "blocked");
  assert.equal(verdict.failedHigh, 1);
  assert.match(verdict.explain, /release-blocking/);
});

test("a failed medium gate is at risk, not blocked", () => {
  const verdict = computeVerdict([gate("stale_work", "fail", "medium"), gate("blockers", "pass", "high")]);
  assert.equal(verdict.state, "at_risk");
});

test("an unverified gate is at risk even when nothing failed", () => {
  const verdict = computeVerdict([gate("estimates", "not_verified"), gate("blockers", "pass", "high")]);
  assert.equal(verdict.state, "at_risk");
  assert.equal(verdict.unverified, 1);
});

test("all pass is ready", () => {
  const verdict = computeVerdict([gate("blockers", "pass", "high"), gate("release_date", "pass", "low")]);
  assert.equal(verdict.state, "ready");
  assert.equal(verdict.label, "Ready to ship");
  assert.equal(verdict.passed, 2);
  assert.equal(verdict.total, 2);
});
