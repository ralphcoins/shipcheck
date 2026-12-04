/**
 * The six gates. Each one answers a question about the release from data that
 * was read, and says "not verified" when the data needed to answer it is not
 * there. No gate guesses, and no gate reports a number it did not receive.
 */

const MAX_EVIDENCE = 12;

function issueEvidence(issue, extra = {}) {
  return {
    kind: "issue",
    key: issue.key,
    label: `${issue.key} · ${issue.summary}`,
    status: issue.status,
    statusCategory: issue.statusCategory,
    ...extra,
  };
}

function daysBetween(a, b) {
  return Math.floor((b.getTime() - a.getTime()) / 86_400_000);
}

function blockersGate(issues, policy) {
  const findings = [];
  for (const issue of issues) {
    if (issue.statusCategory === policy.doneCategory) continue;
    for (const blocker of issue.blockers) {
      findings.push({
        issue: issue.key,
        blocker: blocker.key,
        blockerSummary: blocker.summary,
        blockerStatus: blocker.statusCategory,
        summary: issue.summary,
      });
    }
  }
  if (findings.length === 0) {
    return {
      id: "blockers",
      title: "Unresolved blockers",
      question: "Is any issue in this release still waiting on work that is not done?",
      severity: "high",
      status: "pass",
      summary: "No issue in this release is blocked by an open issue.",
      count: 0,
      evidence: [],
      findings: [],
    };
  }
  const named = findings.slice(0, MAX_EVIDENCE).map((f) => ({
    kind: "issue",
    key: f.issue,
    label: `${f.issue} is blocked by ${f.blocker} (${f.blockerStatus})`,
    detail: f.blockerSummary,
  }));
  return {
    id: "blockers",
    title: "Unresolved blockers",
    question: "Is any issue in this release still waiting on work that is not done?",
    severity: "high",
    status: "fail",
    summary: `${findings.length} blocking link${findings.length === 1 ? "" : "s"} across ${new Set(findings.map((f) => f.issue)).size} issue${new Set(findings.map((f) => f.issue)).size === 1 ? "" : "s"} in this release.`,
    count: findings.length,
    evidence: named,
    truncated: Math.max(0, findings.length - MAX_EVIDENCE),
    findings,
  };
}

function criticalBugsGate(issues, policy, sitePriorities, siteIssueTypes) {
  const bugTypes = policy.bugTypes ?? ["Bug"];
  const open = issues.filter(
    (i) => bugTypes.includes(i.type) && i.statusCategory !== policy.doneCategory && policy.criticalPriorities.includes(i.priority),
  );
  const base = {
    id: "critical_bugs",
    title: "Open high-priority bugs",
    question: "Are high or highest priority bugs still open in this release?",
    severity: "high",
  };
  // With the site's priority list in hand, the question is whether these words
  // exist on this site at all; without it, fall back to looking at the release.
  const configuredExist = Array.isArray(sitePriorities) && sitePriorities.length
    ? policy.criticalPriorities.some((name) => sitePriorities.includes(name))
    : issues.some((i) => policy.criticalPriorities.includes(i.priority));
  if (Array.isArray(siteIssueTypes) && siteIssueTypes.length && !bugTypes.some((name) => siteIssueTypes.includes(name))) {
    return {
      ...base,
      status: "not_verified",
      summary: `This site has no issue type named ${bugTypes.join(" or ")}, so this gate cannot tell which issues are bugs.`,
      reason: "the site has no issue type matching the configured bug types",
      count: null,
      evidence: [],
      findings: [],
    };
  }
  if (!configuredExist && issues.length > 0) {
    return {
      ...base,
      status: "not_verified",
      summary: `No issue in this release carries one of the priorities this gate reads (${policy.criticalPriorities.join(", ")}), so a pass would be a guess about this site's priority names.`,
      reason: "no issue in this release uses the configured critical priorities",
      count: null,
      evidence: [],
      findings: [],
    };
  }
  if (open.length === 0) {
    return { ...base, status: "pass", summary: "No open bug in this release is at High or Highest priority.", count: 0, evidence: [], findings: [] };
  }
  return {
    ...base,
    status: "fail",
    summary: `${open.length} open bug${open.length === 1 ? "" : "s"} at ${policy.criticalPriorities.join(" or ")} priority.`,
    count: open.length,
    evidence: open.slice(0, MAX_EVIDENCE).map((i) => issueEvidence(i, { detail: i.priority })),
    truncated: Math.max(0, open.length - MAX_EVIDENCE),
    findings: open.map((i) => ({ key: i.key, status: i.status, priority: i.priority })),
  };
}

function staleWorkGate(issues, policy, now) {
  const stale = issues.filter((i) => {
    if (i.statusCategory !== policy.inProgressCategory || !i.updated) return false;
    return daysBetween(new Date(i.updated), now) > policy.staleDays;
  });
  const base = {
    id: "stale_work",
    title: "Work with no recent activity",
    question: `Is in-progress work untouched for more than ${policy.staleDays} days?`,
    severity: "medium",
  };
  if (stale.length === 0) {
    return { ...base, status: "pass", summary: `Every in-progress issue was updated within ${policy.staleDays} days.`, count: 0, evidence: [], findings: [] };
  }
  return {
    ...base,
    status: "fail",
    summary: `${stale.length} in-progress issue${stale.length === 1 ? " has" : "s have"} not been updated in more than ${policy.staleDays} days.`,
    count: stale.length,
    evidence: stale.slice(0, MAX_EVIDENCE).map((i) =>
      issueEvidence(i, { detail: `last updated ${i.updated.slice(0, 10)}` }),
    ),
    truncated: Math.max(0, stale.length - MAX_EVIDENCE),
    findings: stale.map((i) => ({ key: i.key, updated: i.updated })),
  };
}

function unassignedGate(issues, policy) {
  const unassigned = issues.filter((i) => i.statusCategory !== policy.doneCategory && !i.assignee);
  const base = {
    id: "unassigned",
    title: "Unassigned work",
    question: "Does every open issue in this release have an owner?",
    severity: "medium",
  };
  if (unassigned.length === 0) {
    return { ...base, status: "pass", summary: "Every open issue in this release has an assignee.", count: 0, evidence: [], findings: [] };
  }
  return {
    ...base,
    status: "fail",
    summary: `${unassigned.length} open issue${unassigned.length === 1 ? "" : "s"} in this release ${unassigned.length === 1 ? "has" : "have"} no assignee.`,
    count: unassigned.length,
    evidence: unassigned.slice(0, MAX_EVIDENCE).map((i) => issueEvidence(i)),
    truncated: Math.max(0, unassigned.length - MAX_EVIDENCE),
    findings: unassigned.map((i) => ({ key: i.key, status: i.status })),
  };
}

function estimatesGate(issues, policy) {
  const base = {
    id: "estimates",
    title: "Estimates on open work",
    question: "Is open work estimated, so the release date means something?",
    severity: "medium",
  };
  const anyEstimated = issues.some((i) => typeof i.estimateSeconds === "number");
  if (!anyEstimated) {
    return {
      ...base,
      status: "warn",
      summary: "This project does not use time estimates, so this gate has nothing to read. It is a warning, not a failure: a project that estimates in story points is still shippable.",
      reason: "no time estimate on any issue in the release",
      count: null,
      evidence: [],
      findings: [],
    };
  }
  const missing = issues.filter((i) => i.statusCategory !== policy.doneCategory && i.estimateSeconds === null);
  if (missing.length === 0) {
    return { ...base, status: "pass", summary: "Every open issue in this release has a time estimate.", count: 0, evidence: [], findings: [] };
  }
  return {
    ...base,
    status: "warn",
    summary: `${missing.length} open issue${missing.length === 1 ? "" : "s"} in this release ${missing.length === 1 ? "has" : "have"} no time estimate.`,
    count: missing.length,
    evidence: missing.slice(0, MAX_EVIDENCE).map((i) => issueEvidence(i)),
    truncated: Math.max(0, missing.length - MAX_EVIDENCE),
    findings: missing.map((i) => ({ key: i.key, status: i.status })),
  };
}

function releaseDateGate(version, now) {
  const base = {
    id: "release_date",
    title: "Release date",
    question: "Does the version carry a release date, and is it still in the future?",
    severity: "low",
  };
  if (!version.releaseDate) {
    return {
      ...base,
      status: "fail",
      summary: "This version has no release date set in Jira.",
      count: null,
      evidence: [{ kind: "version", label: "Release date", value: "not set" }],
      findings: [],
    };
  }
  const releaseDay = new Date(`${version.releaseDate}T00:00:00Z`);
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (releaseDay.getTime() < today.getTime()) {
    return {
      ...base,
      status: "fail",
      summary: `The release date (${version.releaseDate}) has passed and the version is not released.`,
      count: null,
      evidence: [{ kind: "version", label: "Release date", value: version.releaseDate }],
      findings: [],
    };
  }
  return {
    ...base,
    status: "pass",
    summary: `The version is scheduled for ${version.releaseDate}.`,
    count: null,
    evidence: [{ kind: "version", label: "Release date", value: version.releaseDate }],
    findings: [],
  };
}

/**
 * @param {object} input { version, issues, now, policy }
 * @returns {object[]} gates in report order
 */
function unevaluated(gates, truncated) {
  return gates.map((gate) => ({
    id: gate.id,
    title: gate.title,
    question: gate.question,
    severity: gate.severity,
    status: "not_verified",
    summary: `This version has more issues than one read covers (${truncated} left unread), so this gate cannot be answered.`,
    reason: "the issue search hit its page limit",
    count: null,
    evidence: [],
    findings: [],
  }));
}

/**
 * @param {object} input { version, issues, now, policy, truncated, sitePriorities }
 * @returns {object[]} gates in report order
 */
function evaluateGates({ version, issues, now = new Date(), policy, truncated = 0, sitePriorities = null, siteIssueTypes = null }) {
  if (truncated > 0) {
    const skeleton = [
      { id: "blockers", title: "Unresolved blockers", question: "Is any issue in this release still waiting on work that is not done?", severity: "high" },
      { id: "critical_bugs", title: "Open high-priority bugs", question: "Are high or highest priority bugs still open in this release?", severity: "high" },
      { id: "stale_work", title: "Work with no recent activity", question: "Has in-progress work been untouched for more than the stale window?", severity: "medium" },
      { id: "unassigned", title: "Unassigned work", question: "Does every open issue in this release have an owner?", severity: "medium" },
      { id: "estimates", title: "Estimates on open work", question: "Is open work estimated, so the release date means something?", severity: "medium" },
      { id: "release_date", title: "Release date", question: "Does the version carry a release date, and is it still in the future?", severity: "low" },
    ];
    return unevaluated(skeleton, truncated);
  }
  return [
    blockersGate(issues, policy),
    criticalBugsGate(issues, policy, sitePriorities, siteIssueTypes),
    staleWorkGate(issues, policy, now),
    unassignedGate(issues, policy),
    estimatesGate(issues, policy),
    releaseDateGate(version, now),
  ];
}

module.exports = { evaluateGates, MAX_EVIDENCE };
