const test = require("node:test");
const assert = require("node:assert/strict");
const { renderRecord } = require("../src/core/render");
const { computeVerdict } = require("../src/core/verdict");
const { DEFAULT_POLICY } = require("../src/core/policy");

const version = { projectKey: "PROJ", name: "2.4" };

test("the record carries the verdict, every gate, the digest and the policy", () => {
  const gates = [
    { id: "blockers", title: "Unresolved blockers", question: "Is it blocked?", severity: "high", status: "fail", summary: "1 blocking link", evidence: [{ kind: "issue", key: "PROJ-104", label: "PROJ-104", detail: "blocked by PLAT-202" }], findings: [{ issue: "PROJ-104" }] },
    { id: "unassigned", title: "Unassigned work", question: "Owned?", severity: "medium", status: "pass", summary: "Every open issue has an assignee.", evidence: [], findings: [] },
  ];
  const html = renderRecord({
    version,
    gates,
    verdict: computeVerdict(gates),
    policy: DEFAULT_POLICY,
    generatedAt: "2026-12-03T12:00:00.000Z",
    digest: "a".repeat(64),
    siteUrl: "https://example.atlassian.net",
    diff: null,
  });
  assert.match(html, /Not ready to ship/);
  assert.match(html, /Unresolved blockers/);
  assert.match(html, new RegExp("a".repeat(64)));
  assert.match(html, /https:\/\/example\.atlassian\.net\/browse\/PROJ-104/);
  assert.match(html, /stale work 7 days/);
});

test("the record escapes text that would break the page", () => {
  const gates = [
    { id: "x", title: 'Broken <script> & "quotes"', question: "Q?", severity: "low", status: "pass", summary: "a < b & c", evidence: [], findings: [] },
  ];
  const html = renderRecord({
    version,
    gates,
    verdict: computeVerdict(gates),
    policy: DEFAULT_POLICY,
    generatedAt: "2026-12-03T12:00:00.000Z",
    digest: "b".repeat(64),
    siteUrl: "https://example.atlassian.net",
    diff: null,
  });
  assert.ok(!html.includes("<script>"));
  assert.match(html, /Broken &lt;script&gt; &amp; &quot;quotes&quot;/);
});

test("the record shows the change since the last run when there is one", () => {
  const gates = [{ id: "blockers", title: "Unresolved blockers", question: "Q?", severity: "high", status: "pass", summary: "clear", evidence: [], findings: [] }];
  const html = renderRecord({
    version,
    gates,
    verdict: computeVerdict(gates),
    policy: DEFAULT_POLICY,
    generatedAt: "2026-12-03T12:00:00.000Z",
    digest: "c".repeat(64),
    siteUrl: "https://example.atlassian.net",
    diff: { since: "2026-12-02T09:00:00.000Z", resolved: [{ id: "blockers", title: "Unresolved blockers" }], regressed: [], stillFailing: [], unchanged: [], changed: true },
  });
  assert.match(html, /What changed since the last record/);
  assert.match(html, /Resolved: Unresolved blockers/);
});
