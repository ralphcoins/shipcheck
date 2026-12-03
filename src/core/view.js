/**
 * The shape the project page renders. The agent gets `summarize` instead, whose
 * evidence lines are plain strings; the page needs the evidence objects, so the
 * two contracts are kept apart here rather than in the resolver.
 */
function toViewModel(run) {
  return {
    projectKey: run.projectKey,
    version: run.version,
    verdict: run.verdict,
    digest: run.digest,
    checkedAt: run.generatedAt,
    issueCount: Array.isArray(run.issues) ? run.issues.length : (run.issueCount ?? 0),
    policy: run.policy,
    saved: run.saved ?? null,
    gates: (run.gates ?? []).map((gate) => ({
      id: gate.id,
      title: gate.title,
      question: gate.question,
      severity: gate.severity,
      status: gate.status,
      summary: gate.summary,
      reason: gate.reason ?? null,
      count: gate.count ?? 0,
      evidence: gate.evidence ?? [],
      truncated: gate.truncated ?? 0,
    })),
    diff: run.diff ?? null,
    url: run.siteUrl ? `${run.siteUrl}/jira/software/projects/${run.projectKey}` : null,
  };
}

module.exports = { toViewModel };
