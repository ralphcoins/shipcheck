#!/usr/bin/env node
/**
 * Run the app's own service code against the live site, with `@forge/api`
 * replaced by a REST client. This is the closest thing to the deployed app
 * short of a browser: same adapters, same check job, same record renderer, same
 * storage contract — real Jira and real Confluence.
 *
 *   JIRA_SITE=… JIRA_EMAIL=… JIRA_TOKEN=… node scripts/e2e-site.mjs [--fix-demo] [--restore]
 *
 * --fix-demo closes the Highest-priority bug the demo closes, re-checks, and
 * updates the record page, so the "since the last check" diff is exercised too.
 * --restore reopens it, putting the demo back in its blocked state.
 */
import { createRequire } from "node:module";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const Module = require("node:module");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const SITE = (process.env.JIRA_SITE ?? "").replace(/\/$/, "");
const EMAIL = process.env.JIRA_EMAIL ?? process.env.FORGE_EMAIL ?? "";
const TOKEN = process.env.JIRA_TOKEN ?? process.env.FORGE_API_TOKEN ?? "";
if (!SITE || !EMAIL || !TOKEN) {
  console.error("Set JIRA_SITE, JIRA_EMAIL (or FORGE_EMAIL) and JIRA_TOKEN (or FORGE_API_TOKEN).");
  process.exit(2);
}
const FIX = process.argv.includes("--fix-demo");
const RESTORE = process.argv.includes("--restore");
const PROJECT = "SHIP";
const VERSION_NAME = "2.4";
const BUG_KEY = "SHIP-2";

const auth = `Basic ${Buffer.from(`${EMAIL}:${TOKEN}`).toString("base64")}`;

async function call(path, options = {}) {
  const target = path.startsWith("/wiki") ? `${SITE}${path}` : `${SITE}${path}`;
  const response = await fetch(target, {
    method: options.method ?? "GET",
    headers: {
      authorization: auth,
      accept: "application/json",
      ...(options.body ? { "content-type": "application/json" } : {}),
    },
    body: options.body,
  });
  const text = await response.text();
  return {
    ok: response.ok,
    status: response.status,
    headers: { get: (name) => response.headers.get(name) },
    text: async () => text,
    json: async () => JSON.parse(text),
  };
}

const route = (strings, ...values) =>
  strings.reduce((acc, chunk, i) => acc + chunk + (i < values.length ? String(values[i]) : ""), "");

const memory = new Map();
const deny = () => {
  throw new Error("unauthenticated call: every product call must go through asUser() or asApp()");
};
const principal = {
  requestJira: (path, options) => call(path, options),
  requestConfluence: (path, options) => call(path, options),
};
const forgeStub = {
  get requestJira() {
    return deny;
  },
  get requestConfluence() {
    return deny;
  },
  route,
  storage: {
    get: async (key) => memory.get(key),
    set: async (key, value) => void memory.set(key, value),
    delete: async (key) => void memory.delete(key),
  },
  asApp: () => principal,
  asUser: () => principal,
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "@forge/api") return forgeStub;
  if (request === "@forge/kvs") return { kvs: forgeStub.storage };
  return originalLoad.apply(this, arguments);
};

const service = require(resolve(root, "src/service.js"));

async function transition(key, name) {
  const data = await (await call(`/rest/api/3/issue/${key}/transitions`)).json();
  const found = (data.transitions ?? []).find((t) => t.name.toLowerCase() === name.toLowerCase());
  if (!found) throw new Error(`no transition "${name}" on ${key}: ${(data.transitions ?? []).map((t) => t.name).join(", ")}`);
  const response = await call(`/rest/api/3/issue/${key}/transitions`, {
    method: "POST",
    body: JSON.stringify({ transition: { id: found.id } }),
  });
  if (!response.ok) throw new Error(`transition failed: HTTP ${response.status}`);
  return found.name;
}

function report(run, label) {
  console.log(`\n[${label}] ${PROJECT} ${run.version.name}: ${run.verdict.label} (${run.verdict.state})`);
  for (const gate of run.gates) console.log(`  ${gate.status.padEnd(5)} ${gate.id}: ${gate.summary}`);
  if (run.diff) {
    const resolved = run.diff.resolved?.map((g) => g.id) ?? [];
    const failed = run.diff.failed?.map((g) => g.id) ?? [];
    console.log(`  diff: ${resolved.length} resolved (${resolved.join(", ") || "none"}), ${failed.length} newly failed`);
  }
  console.log(`  digest ${run.digest.slice(0, 16)}…, ${run.issues.length} issues`);
}

if (RESTORE) {
  console.log(`reopening ${BUG_KEY}: ${await transition(BUG_KEY, "To Do")}`);
}

const versions = await service.resolveVersionList(PROJECT);
const version = versions.find((v) => v.name === VERSION_NAME);
if (!version) throw new Error(`no version ${VERSION_NAME} in ${PROJECT}`);
console.log(`service resolved ${PROJECT} ${version.name} (id ${version.id})`);

const first = await service.checkVersion(PROJECT, version.id);
report(first, "check");

const record = await service.writeRecord(PROJECT, version.id);
console.log(`  record ${record.created ? "created" : "updated"} p${record.version}: ${record.pageUrl}`);
console.log(`  record diff compared with: ${record.comparedWith ?? "nothing yet (first record)"}`);

const readBack = await (await call(`/wiki/api/v2/pages/${record.pageId}?body-format=storage`)).json();
const stored = readBack.body?.storage?.value ?? "";
console.log(`  page round trip: verdict ${stored.includes(first.verdict.label) ? "ok" : "MISSING"}, digest ${stored.includes(first.digest) ? "ok" : "MISSING"}`);

const view = service.viewModel(first);
const failingGate = view.gates.find((g) => g.status === "fail");
const line = failingGate?.evidence?.[0];
if (!line || typeof line !== "object" || !line.label) {
  throw new Error(`the page view model lost its evidence: ${JSON.stringify(line)}`);
}
console.log(`  page view model: ${view.gates.length} gates, first failing evidence → ${line.key ?? "—"} ${line.label}`);
if (view.issues) throw new Error("the page view model is shipping issue bodies");

const summary = service.summarize(first);
console.log(`  agent summary: ${summary.gates.filter((g) => g.status === "fail").length} failing gate(s), ${summary.gates.find((g) => g.status === "fail")?.evidence?.[0]}`);

if (FIX) {
  console.log(`\nclosing ${BUG_KEY}: ${await transition(BUG_KEY, "Done")}`);
  const second = await service.checkVersion(PROJECT, version.id);
  report(second, "re-check");
  const updated = await service.writeRecord(PROJECT, version.id);
  console.log(`  record ${updated.created ? "created" : "updated"} p${updated.version}: ${updated.pageUrl}`);
  console.log(`  record diff compared with: ${updated.comparedWith ?? "nothing yet"}`);
  if (!updated.created) console.log(`  same page reused (id ${updated.pageId === record.pageId ? "unchanged" : "CHANGED"})`);
}
