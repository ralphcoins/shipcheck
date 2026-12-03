const service = require("./service");

/**
 * Rovo actions. Each one answers from the same service the page uses, and
 * returns text the agent can quote. The agent is told not to add anything.
 */

function target(payload, context) {
  const projectKey = (payload?.projectKey ?? context?.jira?.projectKey ?? "").trim().toUpperCase();
  if (!projectKey) throw new Error("projectKey is required (for example PROJ).");
  return { projectKey, versionName: payload?.version ?? null, versionId: payload?.versionId ?? null };
}

async function checkRelease(payload = {}, context = {}) {
  try {
    const { projectKey, versionName, versionId } = target(payload, context);
    const version = await service.resolveVersion(projectKey, { versionName, versionId });
    const run = await service.checkVersion(projectKey, version.id);
    const summary = service.summarize(run);
    return JSON.stringify({
      ok: true,
      answer: `${run.verdict.label}: ${run.verdict.explain}`,
      project: summary.project,
      version: summary.version,
      verdict: summary.verdict,
      gates: summary.gates,
      digest: summary.digest,
      checkedAt: summary.checkedAt,
    });
  } catch (error) {
    return JSON.stringify({ ok: false, error: error.message });
  }
}

async function whatsChanged(payload = {}, context = {}) {
  try {
    const { projectKey, versionName, versionId } = target(payload, context);
    const version = await service.resolveVersion(projectKey, { versionName, versionId });
    const run = await service.checkVersion(projectKey, version.id);
    const diff = run.diff;
    if (!diff) {
      return JSON.stringify({
        ok: true,
        answer: `There is no earlier check stored for ${projectKey} ${run.version.name}, so this run is the first.`,
        firstRun: true,
        verdict: run.verdict,
      });
    }
    const parts = [];
    for (const g of diff.resolved) parts.push(`Resolved: ${g.title}`);
    for (const g of diff.regressed) parts.push(`Newly failing: ${g.title}`);
    for (const g of diff.stillFailing) {
      if (g.added.length) parts.push(`${g.title}: new ${g.added.join(", ")}`);
      if (g.removed.length) parts.push(`${g.title}: cleared ${g.removed.join(", ")}`);
    }
    return JSON.stringify({
      ok: true,
      answer: diff.changed ? parts.join("; ") : "No gate changed state since the last check.",
      since: diff.since,
      resolved: diff.resolved,
      regressed: diff.regressed,
      stillFailing: diff.stillFailing,
      verdict: run.verdict,
    });
  } catch (error) {
    return JSON.stringify({ ok: false, error: error.message });
  }
}

async function fileBlockers(payload = {}, context = {}) {
  try {
    const { projectKey, versionName, versionId } = target(payload, context);
    const version = await service.resolveVersion(projectKey, { versionName, versionId });
    const result = await service.fileBlockers(projectKey, version.id);
    return JSON.stringify({ ok: true, ...result });
  } catch (error) {
    return JSON.stringify({ ok: false, error: error.message });
  }
}

async function writeRecord(payload = {}, context = {}) {
  try {
    const { projectKey, versionName, versionId } = target(payload, context);
    const version = await service.resolveVersion(projectKey, { versionName, versionId });
    const result = await service.writeRecord(projectKey, version.id, {});
    return JSON.stringify({ ok: true, ...result });
  } catch (error) {
    return JSON.stringify({ ok: false, error: error.message });
  }
}

module.exports = { checkRelease, whatsChanged, fileBlockers, writeRecord };
