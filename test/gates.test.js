const test = require("node:test");
const assert = require("node:assert/strict");
const fixture = require("./fixtures/version-2.4.json");
const { normalizeIssue, normalizeVersion } = require("../src/core/normalize");
const { computeVerdict } = require("../src/core/verdict");
const { evaluateGates } = require("../src/core/gates");
const { DEFAULT_POLICY } = require("../src/core/policy");

const NOW = new Date("2026-12-03T12:00:00.000Z");

function run(overrides = {}) {
  const version = normalizeVersion({ ...fixture.version, ...overrides.version }, "PROJ");
  const issues = fixture.issues.map((issue) => normalizeIssue(issue, DEFAULT_POLICY));
  return evaluateGates({ version, issues, now: NOW, policy: DEFAULT_POLICY });
}

function gate(gates, id) {
  const found = gates.find((g) => g.id === id);
  assert.ok(found, `gate ${id} exists`);
  return found;
}

test("an open blocker fails the blockers gate and names both issues", () => {
  const blockers = gate(run(), "blockers");
  assert.equal(blockers.status, "fail");
  assert.equal(blockers.count, 1);
  assert.equal(blockers.findings[0].issue, "PROJ-104");
  assert.equal(blockers.findings[0].blocker, "PLAT-202");
});

test("a blocker that is already done does not count", () => {
  const blockers = gate(run(), "blockers");
  assert.ok(!blockers.findings.some((f) => f.blocker === "PROJ-201"));
});

test("a high-priority open bug fails; a done high bug does not", () => {
  const bugs = gate(run(), "critical_bugs");
  assert.equal(bugs.status, "fail");
  assert.equal(bugs.count, 1);
  assert.equal(bugs.findings[0].key, "PROJ-102");
});

test("in-progress work untouched for more than the policy window fails", () => {
  const stale = gate(run(), "stale_work");
  assert.equal(stale.status, "fail");
  assert.equal(stale.count, 1);
  assert.equal(stale.findings[0].key, "PROJ-101");
});

test("open issues without an assignee fail the unassigned gate", () => {
  const unassigned = gate(run(), "unassigned");
  assert.equal(unassigned.status, "fail");
  assert.deepEqual(unassigned.findings.map((f) => f.key).sort(), ["PROJ-102", "PROJ-105"]);
});

test("open issues without an estimate are a warning, so a release can still be ready", () => {
  const estimates = gate(run(), "estimates");
  assert.equal(estimates.status, "warn");
  assert.deepEqual(estimates.findings.map((f) => f.key).sort(), ["PROJ-102", "PROJ-105"]);
});

test("a project with no time tracking at all warns rather than failing", () => {
  const version = normalizeVersion(fixture.version, "PROJ");
  const issues = fixture.issues.map((issue) =>
    normalizeIssue({ ...issue, fields: { ...issue.fields, timeoriginalestimate: null } }, DEFAULT_POLICY),
  );
  const estimates = gate(evaluateGates({ version, issues, now: NOW, policy: DEFAULT_POLICY }), "estimates");
  assert.equal(estimates.status, "warn");
  assert.match(estimates.summary, /does not use time estimates/);
  assert.equal(estimates.count, null);
});

test("a release date in the future passes and a missing one fails", () => {
  assert.equal(gate(run(), "release_date").status, "pass");
  assert.equal(gate(run({ version: { releaseDate: null } }), "release_date").status, "fail");
  assert.equal(gate(run({ version: { releaseDate: "2026-11-30" } }), "release_date").status, "fail");
});

test("a clean version passes every gate", () => {
  const version = normalizeVersion({ ...fixture.version, releaseDate: "2027-01-15" }, "PROJ");
  const done = { name: "Done", statusCategory: { key: "done", name: "Done" } };
  const issues = fixture.issues.map((issue) =>
    normalizeIssue(
      {
        ...issue,
        fields: {
          ...issue.fields,
          status: done,
          assignee: { accountId: "acc-1", displayName: "Someone" },
          timeoriginalestimate: 3600,
          issuelinks: [],
        },
      },
      DEFAULT_POLICY,
    ),
  );
  const gates = evaluateGates({ version, issues, now: NOW, policy: DEFAULT_POLICY });
  assert.deepEqual(gates.filter((g) => g.status !== "pass").map((g) => `${g.id}:${g.status}`), []);
});

test("every gate carries the question it answers and a severity", () => {
  for (const gate of run()) {
    assert.ok(gate.question.endsWith("?"), `${gate.id} asks a question`);
    assert.ok(["high", "medium", "low"].includes(gate.severity));
    assert.ok(["pass", "warn", "fail", "not_verified"].includes(gate.status));
  }
});

test("evidence is capped and the overflow is reported rather than dropped", () => {
  const version = normalizeVersion(fixture.version, "PROJ");
  const many = Array.from({ length: 20 }, (_, index) => ({
    key: `PROJ-9${String(index).padStart(2, "0")}`,
    summary: `unassigned item ${index}`,
    type: "Task",
    status: "To Do",
    statusCategory: "To Do",
    priority: "Medium",
    assignee: null,
    updated: "2026-12-02T00:00:00.000Z",
    created: "2026-11-01T00:00:00.000Z",
    estimateSeconds: 3600,
    blockers: [],
    outboundLinks: 0,
  }));
  const unassigned = gate(evaluateGates({ version, issues: many, now: NOW, policy: DEFAULT_POLICY }), "unassigned");
  assert.equal(unassigned.evidence.length, 12);
  assert.equal(unassigned.truncated, 8);
  assert.equal(unassigned.count, 20);
});

test("a release bigger than one read reports every gate as not verified", () => {
  const version = { id: "42", name: "2.4", projectKey: "PROJ", releaseDate: "2026-12-20", released: false };
  const gates = evaluateGates({ version, issues: [], now: NOW, policy: DEFAULT_POLICY, truncated: 1 });
  assert.equal(gates.length, 6);
  for (const gate of gates) {
    assert.equal(gate.status, "not_verified", `${gate.id} cannot answer from a partial read`);
    assert.match(gate.summary, /more issues than one read covers/);
  }
});

test("a site that names its priorities differently gets not verified, not a pass", () => {
  const version = { id: "42", name: "2.4", projectKey: "PROJ", releaseDate: "2026-12-20", released: false };
  const issues = [
    normalizeIssue({ key: "PROJ-1", fields: { summary: "x", issuetype: { name: "Bug" }, priority: { name: "Blocker" }, status: { name: "To Do", statusCategory: { key: "new" } } } }, DEFAULT_POLICY),
    normalizeIssue({ key: "PROJ-2", fields: { summary: "y", issuetype: { name: "Story" }, priority: { name: "Critical" }, status: { name: "To Do", statusCategory: { key: "new" } } } }, DEFAULT_POLICY),
  ];
  const gates = evaluateGates({ version, issues, now: NOW, policy: DEFAULT_POLICY });
  const bugs = gates.find((g) => g.id === "critical_bugs");
  assert.equal(bugs.status, "not_verified");
  assert.match(bugs.summary, /priorities this gate reads/);
});

test("a renamed blocking link type is still read as a blocker", () => {
  const version = { id: "42", name: "2.4", projectKey: "PROJ", releaseDate: "2026-12-20", released: false };
  const issue = normalizeIssue(
    {
      key: "PROJ-9",
      fields: {
        summary: "waiting",
        issuetype: { name: "Story" },
        status: { name: "In Progress", statusCategory: { key: "indeterminate" } },
        issuelinks: [
          {
            type: { name: "Blocks", inward: "is blocked by (hard)", outward: "blocks" },
            inwardIssue: { key: "PLAT-9", fields: { summary: "other work", status: { statusCategory: { key: "indeterminate" } } } },
          },
        ],
      },
    },
    DEFAULT_POLICY,
  );
  const gates = evaluateGates({ version, issues: [issue], now: NOW, policy: DEFAULT_POLICY });
  const blockers = gates.find((g) => g.id === "blockers");
  assert.equal(blockers.status, "fail");
  assert.equal(blockers.findings[0].blocker, "PLAT-9");
});

test("a clean release is ready when the site knows the priorities this gate reads", () => {
  const version = { id: "42", name: "2.4", projectKey: "PROJ", releaseDate: "2026-12-20", released: false };
  const done = { name: "Done", statusCategory: { key: "done" } };
  const issues = [
    normalizeIssue({ key: "PROJ-1", fields: { summary: "x", issuetype: { name: "Story" }, status: done, priority: { name: "Medium" }, timeoriginalestimate: 3600, assignee: { accountId: "a1", displayName: "Sam" } } }, DEFAULT_POLICY),
    normalizeIssue({ key: "PROJ-2", fields: { summary: "y", issuetype: { name: "Bug" }, status: done, priority: { name: "Low" }, timeoriginalestimate: 3600, assignee: { accountId: "a1", displayName: "Sam" } } }, DEFAULT_POLICY),
  ];
  const gates = evaluateGates({ version, issues, now: NOW, policy: DEFAULT_POLICY, sitePriorities: ["Highest", "High", "Medium", "Low", "Lowest"] });
  assert.equal(gates.find((g) => g.id === "critical_bugs").status, "pass");
  assert.equal(computeVerdict(gates).state, "ready");
});

test("a site without the configured priority names gets not verified", () => {
  const version = { id: "42", name: "2.4", projectKey: "PROJ", releaseDate: "2026-12-20", released: false };
  const issues = [
    normalizeIssue({ key: "PROJ-1", fields: { summary: "x", issuetype: { name: "Bug" }, status: { name: "To Do", statusCategory: { key: "new" } }, priority: { name: "Blocker" } } }, DEFAULT_POLICY),
  ];
  const gates = evaluateGates({ version, issues, now: NOW, policy: DEFAULT_POLICY, sitePriorities: ["Blocker", "Critical", "Major", "Minor"] });
  assert.equal(gates.find((g) => g.id === "critical_bugs").status, "not_verified");
});

test("a site with no issue type called Bug gets not verified, not a pass", () => {
  const version = { id: "42", name: "2.4", projectKey: "PROJ", releaseDate: "2026-12-20", released: false };
  const issues = [
    normalizeIssue({ key: "PROJ-1", fields: { summary: "x", issuetype: { name: "Defect" }, priority: { name: "Highest" }, status: { name: "To Do", statusCategory: { key: "new" } } } }, DEFAULT_POLICY),
  ];
  const gates = evaluateGates({ version, issues, now: NOW, policy: DEFAULT_POLICY, sitePriorities: ["Highest", "High"], siteIssueTypes: ["Story", "Defect", "Task"] });
  const bugs = gates.find((g) => g.id === "critical_bugs");
  assert.equal(bugs.status, "not_verified");
  assert.match(bugs.summary, /no issue type named Bug/);
});
