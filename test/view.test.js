const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const { toViewModel } = require("../src/core/view.js");

/** The service pulls in @forge/api through its adapters; nothing is called here. */
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "@forge/api") {
    return {
      requestJira: async () => ({ ok: true, status: 200, text: async () => "{}" }),
      requestConfluence: async () => ({ ok: true, status: 200, text: async () => "{}" }),
      route: (strings, ...values) => strings.reduce((a, s, i) => a + s + (values[i] ?? ""), ""),
      storage: { get: async () => undefined, set: async () => undefined },
    };
  }
  return originalLoad.apply(this, arguments);
};
const { summarize } = require("../src/service.js");

const run = {
  projectKey: "SHIP",
  version: { id: "10100", name: "2.4" },
  verdict: { state: "blocked", label: "Not ready to ship", explain: "1 release-blocking gate failed." },
  digest: "abc123",
  generatedAt: "2026-12-03T07:53:56.000Z",
  siteUrl: "https://example.atlassian.net",
  issues: [{ key: "SHIP-1" }, { key: "SHIP-2" }],
  policy: { staleDays: 7, criticalPriorities: ["Highest", "High"] },
  saved: { recordPageId: null, followupKey: null },
  diff: { resolved: [{ id: "blockers" }], failed: [] },
  gates: [
    {
      id: "blockers",
      title: "Unresolved blockers",
      question: "Is any issue still waiting?",
      severity: "high",
      status: "fail",
      summary: "1 blocking link across 1 issue in this release.",
      count: 1,
      evidence: [{ kind: "issue", key: "SHIP-4", label: "SHIP-4 is blocked by PLAT-33510 (In Progress)", detail: "Ledger v2" }],
      truncated: 2,
      findings: [{ issue: "SHIP-4" }],
    },
  ],
};

test("the page view model keeps evidence objects, drops the issue bodies", () => {
  const view = toViewModel(run);
  assert.equal(view.projectKey, "SHIP");
  assert.equal(view.checkedAt, "2026-12-03T07:53:56.000Z");
  assert.equal(view.issueCount, 2);
  assert.equal(view.issues, undefined);
  assert.equal(view.url, "https://example.atlassian.net/jira/software/projects/SHIP");
  assert.deepEqual(view.gates[0].evidence, run.gates[0].evidence);
  assert.equal(view.gates[0].evidence[0].label, "SHIP-4 is blocked by PLAT-33510 (In Progress)");
  assert.equal(view.gates[0].truncated, 2);
  assert.equal(view.gates[0].count, 1);
  assert.deepEqual(view.diff, run.diff);
});

test("the agent summary carries evidence as text, not objects", () => {
  const summary = summarize(run);
  assert.equal(summary.gates[0].evidence.length, 1);
  assert.equal(typeof summary.gates[0].evidence[0], "string");
  assert.equal(summary.gates[0].evidence[0], "SHIP-4 is blocked by PLAT-33510 (In Progress) — Ledger v2");
});
