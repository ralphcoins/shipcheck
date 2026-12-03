const test = require("node:test");
const assert = require("node:assert/strict");
const fixture = require("./fixtures/version-2.4.json");
const { runCheck } = require("../src/jobs/check");
const { normalizeIssue, normalizeVersion } = require("../src/core/normalize");
const { DEFAULT_POLICY } = require("../src/core/policy");

const NOW = new Date("2026-12-03T12:00:00.000Z");

function fakeJira({ version = fixture.version, issues = fixture.issues } = {}) {
  return {
    calls: [],
    async getVersion(projectKey, versionId) {
      this.calls.push(["getVersion", projectKey, versionId]);
      return normalizeVersion(version, projectKey);
    },
    async listPriorities() {
      this.calls.push(["listPriorities"]);
      return ["Highest", "High", "Medium", "Low", "Lowest"];
    },
    async searchVersionIssues(projectKey) {
      this.calls.push(["searchVersionIssues", projectKey]);
      return {
        issues: issues.map((issue) => normalizeIssue(issue, DEFAULT_POLICY)),
        endpoint: "search/jql",
        jql: `project = "${projectKey}" AND fixVersion = "42"`,
      };
    },
  };
}

test("a check reads the version, evaluates every gate and digests the data it used", async () => {
  const jira = fakeJira();
  const run = await runCheck({ jira, projectKey: "PROJ", versionId: "42", now: NOW });
  assert.deepEqual(jira.calls, [
    ["getVersion", "PROJ", "42"],
    ["searchVersionIssues", "PROJ"],
    ["listPriorities"],
  ]);
  assert.equal(run.gates.length, 6);
  assert.equal(run.verdict.state, "blocked");
  assert.match(run.digest, /^[0-9a-f]{64}$/);
  assert.equal(run.generatedAt, NOW.toISOString());
  assert.equal(run.endpoint, "search/jql");
});

test("the same data read twice digests the same, and a status change moves it", async () => {
  const first = await runCheck({ jira: fakeJira(), projectKey: "PROJ", versionId: "42", now: NOW });
  const second = await runCheck({ jira: fakeJira(), projectKey: "PROJ", versionId: "42", now: NOW });
  assert.equal(first.digest, second.digest);

  const changed = fixture.issues.map((issue) =>
    issue.key === "PROJ-104"
      ? { ...issue, fields: { ...issue.fields, status: { name: "Done", statusCategory: { name: "Done" } } } }
      : issue,
  );
  const third = await runCheck({ jira: fakeJira({ issues: changed }), projectKey: "PROJ", versionId: "42", now: NOW });
  assert.notEqual(first.digest, third.digest);
  assert.equal(third.gates.find((g) => g.id === "blockers").status, "pass");
});

test("a second check over the same version carries a diff against the first", async () => {
  const first = await runCheck({ jira: fakeJira(), projectKey: "PROJ", versionId: "42", now: NOW });
  const fixed = fixture.issues.map((issue) =>
    issue.key === "PROJ-104"
      ? { ...issue, fields: { ...issue.fields, status: { name: "Done", statusCategory: { name: "Done" } } } }
      : issue,
  );
  const second = await runCheck({
    jira: fakeJira({ issues: fixed }),
    projectKey: "PROJ",
    versionId: "42",
    now: NOW,
    previous: { at: first.generatedAt, gates: first.gates },
  });
  assert.equal(second.diff.changed, true);
  assert.deepEqual(second.diff.resolved.map((g) => g.id), ["blockers"]);
});

test("a Jira failure surfaces as an error, never as an empty clean report", async () => {
  const jira = {
    async getVersion() {
      throw new Error("Reading versions of PROJ failed: HTTP 403");
    },
    async listPriorities() {
      return ["Highest", "High"];
    },
    async searchVersionIssues() {
      throw new Error("should not be reached");
    },
  };
  await assert.rejects(() => runCheck({ jira, projectKey: "PROJ", versionId: "42", now: NOW }), /HTTP 403/);
});
