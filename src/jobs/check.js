const { evaluateGates } = require("../core/gates");
const { computeVerdict } = require("../core/verdict");
const { snapshotDigest, diffRuns } = require("../core/digest");
const { DEFAULT_POLICY } = require("../core/policy");

/**
 * One check: read the version and its issues, evaluate the gates, digest the
 * data the verdict used. Every dependency is injected so the whole path runs
 * in tests against recorded payloads.
 */
async function runCheck({ jira, projectKey, versionId, now = new Date(), policy = DEFAULT_POLICY, previous = null }) {
  const version = await jira.getVersion(projectKey, versionId);
  const search = await jira.searchVersionIssues(projectKey, versionId, policy);
  const issues = search.issues;
  const sitePriorities = await jira.listPriorities().catch(() => null);
  const siteIssueTypes = await jira.listIssueTypes?.().catch(() => null) ?? null;
  const gates = evaluateGates({ version, issues, now, policy, truncated: search.truncated ?? 0, sitePriorities, siteIssueTypes });
  const verdict = computeVerdict(gates);
  const snapshot = {
    version: {
      id: version.id,
      name: version.name,
      projectKey: version.projectKey,
      releaseDate: version.releaseDate,
      startDate: version.startDate,
      released: version.released,
    },
    issues: issues.map((i) => ({
      key: i.key,
      statusCategory: i.statusCategory,
      status: i.status,
      type: i.type,
      priority: i.priority,
      assignee: i.assignee ? i.assignee.accountId ?? i.assignee.displayName : null,
      updated: i.updated,
      estimateSeconds: i.estimateSeconds,
      blockers: i.blockers.map((b) => `${b.key}:${b.statusCategory}`).sort(),
    })),
    policy,
  };
  const at = now.toISOString();
  return {
    projectKey,
    version,
    issues,
    gates,
    verdict,
    policy,
    generatedAt: at,
    digest: snapshotDigest(snapshot),
    snapshot,
    endpoint: search.endpoint,
    truncated: search.truncated ?? 0,
    jql: search.jql,
    previous,
    diff: previous ? diffRuns(previous, { gates, at }) : null,
  };
}

module.exports = { runCheck };
