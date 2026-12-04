const { kvs: storage } = require("@forge/kvs");

/**
 * Forge app storage keeps the previous run per version (for the diff) and the
 * ids of the page and follow-up issue so a second click updates rather than
 * duplicates.
 */
function key(projectKey, versionId) {
  return `shipcheck:v1:${projectKey}:${versionId}`;
}

async function read(projectKey, versionId) {
  const record = await storage.get(key(projectKey, versionId));
  return record && typeof record === "object" ? record : {};
}

async function write(projectKey, versionId, patch) {
  const current = await read(projectKey, versionId);
  const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
  await storage.set(key(projectKey, versionId), next);
  return next;
}

async function previousRun(projectKey, versionId) {
  const record = await read(projectKey, versionId);
  return record.lastRun ?? null;
}

async function saveRun(projectKey, versionId, run) {
  return write(projectKey, versionId, {
    lastRun: { at: run.generatedAt, gates: run.gates, verdict: run.verdict, digest: run.digest },
  });
}

module.exports = { key, read, write, previousRun, saveRun };
