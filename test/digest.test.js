const test = require("node:test");
const assert = require("node:assert/strict");
const { canonical, snapshotDigest, diffRuns } = require("../src/core/digest");

test("the canonical form does not depend on key order", () => {
  assert.equal(canonical({ a: 1, b: { c: 2, d: [3, 4] } }), canonical({ b: { d: [3, 4], c: 2 }, a: 1 }));
});

test("the same data digests the same, a changed field does not", () => {
  const a = { version: { id: "42" }, issues: [{ key: "P-1", statusCategory: "To Do" }] };
  const b = JSON.parse(JSON.stringify(a));
  const c = JSON.parse(JSON.stringify(a));
  c.issues[0].statusCategory = "Done";
  assert.equal(snapshotDigest(a), snapshotDigest(b));
  assert.notEqual(snapshotDigest(a), snapshotDigest(c));
  assert.match(snapshotDigest(a), /^[0-9a-f]{64}$/);
});

test("the diff reports a resolved gate and a newly failing one", () => {
  const previous = {
    at: "2026-12-02T10:00:00.000Z",
    gates: [
      { id: "blockers", title: "Unresolved blockers", status: "fail", findings: [{ key: "P-1" }] },
      { id: "unassigned", title: "Unassigned work", status: "pass", findings: [] },
    ],
  };
  const current = {
    gates: [
      { id: "blockers", title: "Unresolved blockers", status: "pass", findings: [] },
      { id: "unassigned", title: "Unassigned work", status: "fail", findings: [{ key: "P-2" }] },
    ],
  };
  const diff = diffRuns(previous, current);
  assert.equal(diff.changed, true);
  assert.deepEqual(diff.resolved.map((g) => g.id), ["blockers"]);
  assert.deepEqual(diff.regressed.map((g) => g.id), ["unassigned"]);
});

test("a still-failing gate lists the issues that joined and left", () => {
  const previous = { at: "x", gates: [{ id: "blockers", title: "B", status: "fail", findings: [{ key: "P-1" }, { key: "P-2" }] }] };
  const current = { gates: [{ id: "blockers", title: "B", status: "fail", findings: [{ key: "P-2" }, { key: "P-3" }] }] };
  const diff = diffRuns(previous, current);
  assert.deepEqual(diff.stillFailing[0].added, ["P-3"]);
  assert.deepEqual(diff.stillFailing[0].removed, ["P-1"]);
  assert.equal(diff.changed, true);
});

test("no previous run means no diff", () => {
  assert.equal(diffRuns(null, { gates: [] }), null);
});
