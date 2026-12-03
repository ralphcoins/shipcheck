#!/usr/bin/env node
/**
 * Prove the record the app writes is accepted by Confluence: render it from a
 * captured Jira payload and create the page through the same REST calls the
 * adapter makes, then read it back and check the verdict and digest survived
 * the round trip.
 *
 *   JIRA_SITE=https://… JIRA_EMAIL=… JIRA_TOKEN=… \
 *   node scripts/verify-record.mjs test/fixtures/live-ship-2.4.json [--delete]
 */
import { readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { normalizeIssue, normalizeVersion } = require(resolve(root, "src/core/normalize.js"));
const { evaluateGates } = require(resolve(root, "src/core/gates.js"));
const { computeVerdict } = require(resolve(root, "src/core/verdict.js"));
const { snapshotDigest } = require(resolve(root, "src/core/digest.js"));
const { renderRecord } = require(resolve(root, "src/core/render.js"));
const { DEFAULT_POLICY } = require(resolve(root, "src/core/policy.js"));

const SITE = (process.env.JIRA_SITE ?? "").replace(/\/$/, "");
const EMAIL = process.env.JIRA_EMAIL ?? process.env.FORGE_EMAIL ?? "";
const TOKEN = process.env.JIRA_TOKEN ?? process.env.FORGE_API_TOKEN ?? "";
const DELETE = process.argv.includes("--delete");
if (!SITE || !EMAIL || !TOKEN) {
  console.error("Set JIRA_SITE, JIRA_EMAIL (or FORGE_EMAIL) and JIRA_TOKEN (or FORGE_API_TOKEN).");
  process.exit(2);
}
const auth = `Basic ${Buffer.from(`${EMAIL}:${TOKEN}`).toString("base64")}`;

async function api(method, path, body, base = SITE) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: auth, accept: "application/json", "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path} → HTTP ${response.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

const file = resolve(process.cwd(), process.argv[2] ?? "test/fixtures/live-ship-2.4.json");
const capture = JSON.parse(await readFile(file, "utf8"));
const version = normalizeVersion(capture.version, capture.project);
const issues = capture.issues.map((issue) => normalizeIssue(issue, DEFAULT_POLICY));
const gates = evaluateGates({ version, issues, now: new Date(), policy: DEFAULT_POLICY });
const verdict = computeVerdict(gates);
const digest = snapshotDigest({ version, issues });
const html = renderRecord({
  version,
  gates,
  verdict,
  policy: DEFAULT_POLICY,
  generatedAt: new Date().toISOString(),
  digest,
  siteUrl: capture.site,
  diff: null,
});

const spaces = await api("GET", "/wiki/api/v2/spaces?limit=25&type=global");
const space = (spaces.results ?? [])[0];
if (!space) throw new Error("no Confluence space found");
console.log(`space: ${space.name} (${space.key})`);

const title = `ShipCheck verification ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;
const page = await api("POST", "/wiki/api/v2/pages", {
  spaceId: space.id,
  status: "current",
  title,
  body: { representation: "storage", value: html },
});
console.log(`created page ${page.id} (v${page.version?.number})`);

const readBack = await api("GET", `/wiki/api/v2/pages/${page.id}?body-format=storage`);
const stored = readBack.body?.storage?.value ?? "";
const checks = [
  ["verdict survived", stored.includes(verdict.label)],
  ["digest survived", stored.includes(digest)],
  ["gate table survived", stored.includes("Unresolved blockers")],
  ["issue link survived", /<a href="[^"]+\/browse\/[A-Z][A-Z0-9]+-\d+"/.test(stored)],
];
for (const [name, ok] of checks) console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
console.log(`page: ${SITE}/wiki/pages/${page.id}`);

if (DELETE) {
  await api("DELETE", `/wiki/api/v2/pages/${page.id}`);
  console.log("page deleted");
}
process.exit(checks.every(([, ok]) => ok) ? 0 : 1);
