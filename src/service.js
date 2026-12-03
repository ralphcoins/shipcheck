const jira = require("./adapters/jira");
const confluence = require("./adapters/confluence");
const store = require("./adapters/store");
const { runCheck } = require("./jobs/check");
const { renderRecord } = require("./core/render");
const { toViewModel } = require("./core/view");
const { diffRuns } = require("./core/digest");
const { recordUrl } = require("./core/links");

let cachedSite = null;

async function site() {
  if (!cachedSite) cachedSite = await jira.siteInfo();
  return cachedSite;
}

function newestFirst(a, b) {
  const aDate = a.releaseDate ?? "9999-12-31";
  const bDate = b.releaseDate ?? "9999-12-31";
  return aDate.localeCompare(bDate);
}

/**
 * Find the version the user means. An explicit id wins; a name is matched
 * case-insensitively; otherwise the next unreleased version with the earliest
 * release date is the sensible default for "are we ready to ship".
 */
async function resolveVersion(projectKey, { versionId, versionName } = {}) {
  const versions = await jira.listVersions(projectKey);
  if (versionId) {
    const found = versions.find((v) => String(v.id) === String(versionId));
    if (!found) throw new Error(`Version ${versionId} is not in project ${projectKey}`);
    return found;
  }
  if (versionName) {
    const wanted = String(versionName).trim().toLowerCase();
    const found = versions.find((v) => v.name.toLowerCase() === wanted);
    if (!found) {
      throw new Error(
        `No version named "${versionName}" in ${projectKey}. Versions: ${versions.map((v) => v.name).join(", ") || "none"}`,
      );
    }
    return found;
  }
  const next = versions
    .filter((v) => !v.released && !v.archived)
    .sort(newestFirst)[0];
  if (!next) throw new Error(`${projectKey} has no unreleased version to check.`);
  return next;
}

async function resolveVersionList(projectKey) {
  return jira.listVersions(projectKey);
}

async function checkVersion(projectKey, versionId) {
  const saved = await store.read(projectKey, versionId);
  const previous = saved.lastRun ?? null;
  const run = await runCheck({
    jira,
    projectKey,
    versionId,
    previous: previous ? { at: previous.at, gates: previous.gates } : null,
  });
  run.siteUrl = (await site()).baseUrl;
  run.saved = { recordPageId: saved.recordPageId ?? null, followupKey: saved.followupKey ?? null };
  await store.saveRun(projectKey, versionId, run);
  return run;
}

/** The page's contract: gates with their evidence objects, no issue bodies. */
function viewModel(run) {
  return toViewModel(run);
}

/** A compact shape for the agent, which must not be handed 50 KB of JSON. */
function summarize(run) {
  return {
    project: run.projectKey,
    version: run.version.name,
    verdict: run.verdict,
    digest: run.digest,
    checkedAt: run.generatedAt,
    issueCount: run.issues.length,
    policy: run.policy,
    saved: run.saved ?? null,
    gates: run.gates.map((gate) => ({
      id: gate.id,
      title: gate.title,
      severity: gate.severity,
      status: gate.status,
      summary: gate.summary,
      evidence: gate.evidence
        .slice(0, 8)
        .map((item) => `${item.label}${item.detail ? ` — ${item.detail}` : ""}`),
    })),
    diff: run.diff,
    url: run.siteUrl ? `${run.siteUrl}/jira/software/projects/${run.projectKey}` : null,
  };
}

async function spaces() {
  return confluence.listSpaces();
}

async function defaultSpace() {
  const list = await spaces();
  return list[0] ?? null;
}

async function writeRecord(projectKey, versionId, { spaceId, spaceKey } = {}) {
  const run = await checkVersion(projectKey, versionId);
  const saved = await store.read(projectKey, versionId);
  const space = spaceId && spaceKey ? { id: spaceId, key: spaceKey } : await defaultSpace();
  if (!space) throw new Error("This site has no Confluence space the app can write to.");
  const title = confluence.recordTitle(projectKey, run.version.name);
  const existing = saved.recordPageId
    ? { id: saved.recordPageId, version: saved.recordPageVersion ?? 1 }
    : await confluence.findPageByTitle(space.id, space.key, title);
  // The record compares against the last record written, not the last page
  // view, so "what changed" means what the pitch says it means.
  const recordDiff = saved.lastRecord ? diffRuns(saved.lastRecord, { gates: run.gates, at: run.generatedAt }) : null;
  const html = renderRecord({ ...run, diff: recordDiff });
  const page = existing
    ? await confluence.updatePage({ pageId: existing.id, title, nextVersion: (existing.version ?? 1) + 1, storageValue: html })
    : await confluence.createPage({ spaceId: space.id, spaceKey: space.key, title, storageValue: html });
  await store.write(projectKey, versionId, {
    recordPageId: page.id,
    recordPageVersion: page.version,
    recordSpaceId: space.id,
    lastRecord: { at: run.generatedAt, gates: run.gates, verdict: run.verdict, digest: run.digest, pageId: page.id },
  });
  const pageUrl = recordUrl({ siteUrl: run.siteUrl, base: page.base, webui: page.webui, pageId: page.id });
  return {
    pageId: page.id,
    pageUrl,
    title,
    version: page.version,
    created: !existing,
    comparedWith: recordDiff?.since ?? null,
  };
}

function adfFromLines(lines) {
  const content = [];
  for (const line of lines) {
    if (line.startsWith("- ")) {
      const text = line.slice(2);
      const last = content[content.length - 1];
      if (last && last.type === "bulletList") {
        last.content.push({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
      } else {
        content.push({ type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }] });
      }
    } else {
      content.push({ type: "paragraph", content: line ? [{ type: "text", text: line }] : [] });
    }
  }
  return { type: "doc", version: 1, content };
}

async function fileBlockers(projectKey, versionId) {
  const run = await checkVersion(projectKey, versionId);
  const saved = await store.read(projectKey, versionId);
  const failing = run.gates.filter((g) => g.status === "fail");
  if (failing.length === 0) {
    return { filed: false, alreadyFiled: false, reason: "No gate failed, so there is nothing to file." };
  }
  if (saved.followupKey) {
    return {
      filed: false,
      alreadyFiled: true,
      key: saved.followupKey,
      url: `${run.siteUrl}/browse/${saved.followupKey}`,
      reason: `A follow-up issue was already filed for this version: ${saved.followupKey}.`,
    };
  }
  const lines = [
    `ShipCheck found ${failing.length} failing gate${failing.length === 1 ? "" : "s"} for ${projectKey} ${run.version.name} on ${run.generatedAt.slice(0, 10)}.`,
    "",
    ...failing.flatMap((gate) => [
      `${gate.title} (${gate.severity}): ${gate.summary}`,
      ...gate.evidence.slice(0, 6).map((item) => `- ${item.label}${item.detail ? ` — ${item.detail}` : ""}`),
    ]),
    "",
    `Data digest: ${run.digest}`,
  ];
  const issue = await jira.createIssue({
    projectKey,
    summary: `[ShipCheck] ${failing.length} blocker${failing.length === 1 ? "" : "s"} before ${run.version.name}`,
    description: adfFromLines(lines),
    labels: ["shipcheck", "release-blocker"],
  });
  await store.write(projectKey, versionId, { followupKey: issue.key });
  return { filed: true, alreadyFiled: false, key: issue.key, url: `${run.siteUrl}/browse/${issue.key}` };
}

module.exports = { resolveVersion, resolveVersionList, checkVersion, viewModel, summarize, spaces, writeRecord, fileBlockers, site };
