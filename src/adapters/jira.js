const { asUser, route } = require("@forge/api");
const { normalizeIssue, normalizeVersion } = require("../core/normalize");
const { DEFAULT_POLICY } = require("../core/policy");

const BASE_FIELDS = [
  "summary",
  "status",
  "priority",
  "assignee",
  "updated",
  "created",
  "timeoriginalestimate",
  "issuetype",
  "issuelinks",
  "labels",
];

async function readJson(response, label) {
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${label} failed: HTTP ${response.status}${text ? ` — ${text.slice(0, 300)}` : ""}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label} returned a body that is not JSON (HTTP ${response.status})`);
  }
}

async function listVersions(projectKey) {
  const response = await asUser().requestJira(route`/rest/api/3/project/${projectKey}/versions`);
  const data = await readJson(response, `Reading versions of ${projectKey}`);
  return data.map((v) => normalizeVersion(v, projectKey));
}

async function getVersion(projectKey, versionId) {
  const versions = await listVersions(projectKey);
  const found = versions.find((v) => String(v.id) === String(versionId));
  if (!found) throw new Error(`Version ${versionId} is not in project ${projectKey}`);
  return found;
}

const PROJECT_KEY = /^[A-Z][A-Z0-9_]{0,254}$/;

function jqlForVersion(projectKey, versionId, policy = DEFAULT_POLICY) {
  if (!PROJECT_KEY.test(projectKey)) throw new Error(`Not a Jira project key: ${projectKey}`);
  // JQL excludes issues with no labels from a `labels != x` clause, so the
  // empty case has to be spelled out or most issues vanish from the release.
  const ignore = (policy.ignoreLabels ?? []).map((label) => `AND (labels is EMPTY OR labels != "${label}")`).join(" ");
  return `project = "${projectKey}" AND fixVersion = "${versionId}" ${ignore} ORDER BY key ASC`.replace(/\s+/g, " ").trim();
}

/**
 * Jira Cloud moved issue search to /rest/api/3/search/jql with cursor
 * pagination. Older sites still answer /rest/api/3/search, so a 404 or 410 on
 * the cursor endpoint falls back once, and the report records which one ran.
 * Both return `truncated`: a release bigger than the read limit is reported as
 * unread data rather than as a clean pass.
 */
async function paginateJql(jql, maxIssues, pageSize) {
  const issues = [];
  let token;
  for (;;) {
    const body = { jql, fields: BASE_FIELDS, maxResults: pageSize };
    if (token) body.nextPageToken = token;
    const response = await asUser().requestJira(route`/rest/api/3/search/jql`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
    });
    if (response.status === 404 || response.status === 410) return null;
    const data = await readJson(response, "Searching issues");
    const page = data.issues ?? [];
    issues.push(...page);
    token = data.nextPageToken;
    if (!token || page.length === 0) return { issues, endpoint: "search/jql", truncated: 0 };
    if (issues.length >= maxIssues) return { issues, endpoint: "search/jql", truncated: 1 };
  }
}

async function paginateLegacy(jql, maxIssues, pageSize) {
  const issues = [];
  const fields = BASE_FIELDS.join(",");
  for (;;) {
    const response = await asUser().requestJira(
      route`/rest/api/3/search?jql=${jql}&fields=${fields}&startAt=${String(issues.length)}&maxResults=${String(pageSize)}`,
    );
    const data = await readJson(response, "Searching issues (legacy endpoint)");
    const page = data.issues ?? [];
    issues.push(...page);
    if (page.length === 0 || issues.length >= (data.total ?? 0)) return { issues, endpoint: "search (legacy)", truncated: 0 };
    if (issues.length >= maxIssues) return { issues, endpoint: "search (legacy)", truncated: 1 };
  }
}

async function searchIssues(jql, { pageSize = 100, maxIssues = DEFAULT_POLICY.maxIssues } = {}) {
  return (await paginateJql(jql, maxIssues, pageSize)) ?? paginateLegacy(jql, maxIssues, pageSize);
}

async function searchVersionIssues(projectKey, versionId, policy = DEFAULT_POLICY) {
  const jql = jqlForVersion(projectKey, versionId, policy);
  const { issues, endpoint, truncated } = await searchIssues(jql, { maxIssues: policy.maxIssues ?? DEFAULT_POLICY.maxIssues });
  return { issues: issues.map((issue) => normalizeIssue(issue, policy)), endpoint, jql, truncated };
}

/** The priority names this site actually uses, so a gate can tell "none here" from "not this site's word". */
async function listPriorities() {
  const response = await asUser().requestJira(route`/rest/api/3/priority`);
  const data = await readJson(response, "Reading site priorities");
  return (Array.isArray(data) ? data : []).map((priority) => priority.name).filter(Boolean);
}

/** The issue type names this site defines, so "no bugs" can be told from "this site has no type called Bug". */
async function listIssueTypes() {
  const response = await asUser().requestJira(route`/rest/api/3/issuetype`);
  const data = await readJson(response, "Reading site issue types");
  return (Array.isArray(data) ? data : []).map((type) => type.name).filter(Boolean);
}

async function siteInfo() {
  const response = await asUser().requestJira(route`/rest/api/3/serverInfo`);
  const data = await readJson(response, "Reading site information");
  return { baseUrl: data.baseUrl, cloudId: data.cloudId ?? null };
}

/**
 * The follow-up issue deliberately carries no fixVersion: an issue filed by the
 * check must not become part of the release it is measuring.
 */
async function createIssue({ projectKey, summary, description, labels, issueType }) {
  const type = issueType ?? (await defaultIssueType(projectKey));
  const body = {
    fields: {
      project: { key: projectKey },
      summary,
      issuetype: { name: type },
      ...(description ? { description } : {}),
      ...(labels ? { labels } : {}),
    },
  };
  const response = await asUser().requestJira(route`/rest/api/3/issue`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
  const data = await readJson(response, "Creating the follow-up issue");
  return { key: data.key, id: data.id };
}

/** Projects vary in which types they allow; prefer Task, else the first ordinary one. */
async function defaultIssueType(projectKey) {
  try {
    const response = await asUser().requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=50`);
    const data = await readJson(response, "Reading the issue types of " + projectKey);
    const types = (data.issueTypes ?? []).filter((type) => !type.subtask);
    return (types.find((type) => type.name === "Task") ?? types[0])?.name ?? "Task";
  } catch {
    return "Task";
  }
}

module.exports = {
  listVersions,
  getVersion,
  searchVersionIssues,
  searchIssues,
  siteInfo,
  listPriorities,
  listIssueTypes,
  createIssue,
  defaultIssueType,
  jqlForVersion,
  BASE_FIELDS,
};
