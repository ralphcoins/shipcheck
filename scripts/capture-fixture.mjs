#!/usr/bin/env node
/**
 * Capture the exact Jira payload the app's resolver will read, so the gates can
 * be checked against the real site without a browser. Credentials come from the
 * environment (never printed); the output holds issue data only.
 *
 *   JIRA_SITE=https://… JIRA_EMAIL=… JIRA_TOKEN=… \
 *   node scripts/capture-fixture.mjs --project SHIP --version 2.4 --out test/fixtures/live-ship-2.4.json
 */
import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? fallback : args[index + 1];
};

const SITE = (process.env.JIRA_SITE ?? "").replace(/\/$/, "");
const EMAIL = process.env.JIRA_EMAIL ?? process.env.FORGE_EMAIL ?? "";
const TOKEN = process.env.JIRA_TOKEN ?? process.env.FORGE_API_TOKEN ?? "";
const PROJECT = opt("project", "SHIP");
const VERSION_NAME = opt("version", "2.4");
const OUT = resolve(root, opt("out", `test/fixtures/live-${PROJECT.toLowerCase()}-${VERSION_NAME}.json`));

if (!SITE || !EMAIL || !TOKEN) {
  console.error("Set JIRA_SITE, JIRA_EMAIL (or FORGE_EMAIL) and JIRA_TOKEN (or FORGE_API_TOKEN).");
  process.exit(2);
}

const auth = `Basic ${Buffer.from(`${EMAIL}:${TOKEN}`).toString("base64")}`;

async function api(method, path, body) {
  const response = await fetch(`${SITE}${path}`, {
    method,
    headers: { authorization: auth, accept: "application/json", "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path} → HTTP ${response.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

const FIELDS = [
  "summary",
  "status",
  "priority",
  "assignee",
  "updated",
  "created",
  "timeoriginalestimate",
  "issuetype",
  "issuelinks",
];

const versions = await api("GET", `/rest/api/3/project/${PROJECT}/versions`);
const version = versions.find((v) => v.name === VERSION_NAME);
if (!version) throw new Error(`no version ${VERSION_NAME} in ${PROJECT}; found ${versions.map((v) => v.name).join(", ")}`);

const jql = `project = "${PROJECT}" AND fixVersion = "${version.id}" ORDER BY key ASC`;
const issues = [];
let token;
let endpoint = "search/jql";
while (true) {
  const body = { jql, fields: FIELDS, maxResults: 100, ...(token ? { nextPageToken: token } : {}) };
  const response = await fetch(`${SITE}/rest/api/3/search/jql`, {
    method: "POST",
    headers: { authorization: auth, accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (response.status === 404 || response.status === 410) {
    endpoint = "search (legacy)";
    break;
  }
  const text = await response.text();
  if (!response.ok) throw new Error(`search/jql → HTTP ${response.status}: ${text.slice(0, 300)}`);
  const data = JSON.parse(text);
  issues.push(...(data.issues ?? []));
  token = data.nextPageToken;
  if (!token || (data.issues ?? []).length === 0) break;
}

if (endpoint === "search (legacy)") {
  const data = await api("GET", `/rest/api/3/search?jql=${encodeURIComponent(jql)}&fields=${FIELDS.join(",")}&maxResults=100`);
  issues.push(...(data.issues ?? []));
}

await mkdir(dirname(OUT), { recursive: true });
await writeFile(
  OUT,
  JSON.stringify({ capturedAt: new Date().toISOString(), site: SITE, project: PROJECT, version, endpoint, jql, issues }, null, 2),
  "utf8",
);
console.log(`captured ${issues.length} issues from ${PROJECT} ${version.name} (${endpoint}) → ${OUT}`);
