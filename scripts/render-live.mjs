#!/usr/bin/env node
/**
 * Screenshots of the shipped UI rendered from the resolver's own answers for a
 * real Jira site: the same code path the page takes in Jira, minus the Jira
 * chrome. The app's service runs against the live site through a REST stand-in
 * for `@forge/api`, its answers are written beside the UI bundle, and headless
 * Chromium renders them.
 *
 *   JIRA_SITE=… JIRA_EMAIL=… JIRA_TOKEN=… node scripts/render-live.mjs [--project SHIP] [--version 2.4]
 */
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { outDir, PORT, buildHarness, serve } from "./ui-harness.mjs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Module = require("node:module");
const root = resolve(new URL("..", import.meta.url).pathname);

const SITE = (process.env.JIRA_SITE ?? "").replace(/\/$/, "");
const EMAIL = process.env.JIRA_EMAIL ?? process.env.FORGE_EMAIL ?? "";
const TOKEN = process.env.JIRA_TOKEN ?? process.env.FORGE_API_TOKEN ?? "";
if (!SITE || !EMAIL || !TOKEN) {
  console.error("Set JIRA_SITE, JIRA_EMAIL (or FORGE_EMAIL) and JIRA_TOKEN (or FORGE_API_TOKEN).");
  process.exit(2);
}
const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const PROJECT = opt("project", "SHIP");
const VERSION_NAME = opt("version", "2.4");

const auth = `Basic ${Buffer.from(`${EMAIL}:${TOKEN}`).toString("base64")}`;
const call = async (path, options = {}) => {
  const response = await fetch(`${SITE}${path}`, {
    method: options.method ?? "GET",
    headers: { authorization: auth, accept: "application/json", ...(options.body ? { "content-type": "application/json" } : {}) },
    body: options.body,
  });
  const text = await response.text();
  return { ok: response.ok, status: response.status, text: async () => text };
};
const route = (strings, ...values) =>
  strings.reduce((acc, chunk, i) => acc + chunk + (i < values.length ? String(values[i]) : ""), "");
const memory = new Map();
const deny = () => {
  throw new Error("unauthenticated call: every product call must go through asUser() or asApp()");
};
const principal = { requestJira: call, requestConfluence: call };
const forgeStub = {
  get requestJira() {
    return deny;
  },
  get requestConfluence() {
    return deny;
  },
  route,
  storage: { get: async (k) => memory.get(k), set: async (k, v) => void memory.set(k, v), delete: async (k) => void memory.delete(k) },
  asApp: () => principal,
  asUser: () => principal,
};
const originalLoad = Module._load;
Module._load = function (request) {
  if (request === "@forge/api") return forgeStub;
  if (request === "@forge/kvs") return { kvs: forgeStub.storage };
  return originalLoad.apply(this, arguments);
};
const service = require(resolve(root, "src/service.js"));

const versions = await service.resolveVersionList(PROJECT);
const version = versions.find((v) => v.name === VERSION_NAME);
if (!version) throw new Error(`no version ${VERSION_NAME} in ${PROJECT}`);
const spaces = await service.spaces().catch(() => []);
const site = await service.site().catch(() => ({ baseUrl: SITE }));
const run = service.viewModel(await service.checkVersion(PROJECT, version.id));

await writeFile(
  resolve(outDir, "live.json"),
  JSON.stringify({ bootstrap: { projectKey: PROJECT, versions, spaces, siteUrl: site.baseUrl }, run }, null, 2),
  "utf8",
);
console.log(`live payload: ${PROJECT} ${version.name}, ${run.issueCount} issues, verdict ${run.verdict.label}`);

await buildHarness();
const server = await serve();
const errors = [];
try {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 940 }, deviceScaleFactor: 2 });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "networkidle" });
  await page.waitForSelector(".verdict-state", { timeout: 15_000 });
  await page.screenshot({ path: resolve(outDir, "live-desktop.png"), fullPage: true });

  const details = page.locator("details.gate-evidence");
  for (let i = 0; i < Math.min(await details.count(), 2); i += 1) await details.nth(i).click();
  await page.screenshot({ path: resolve(outDir, "live-evidence.png"), fullPage: true });

  const text = await page.locator("body").innerText();
  await writeFile(resolve(outDir, "text-live.txt"), text, "utf8");
  const evidence = await page.locator(".evidence-list").first().innerText();
  await browser.close();
  console.log(`evidence rendered: ${JSON.stringify(evidence.split("\n").slice(0, 2))}`);
  if (/undefined/.test(text)) errors.push("the word undefined appears on the page");
  if (!text.includes(run.verdict.label)) errors.push(`verdict ${run.verdict.label} missing from the page`);
  if (!text.includes(`${run.issueCount} issue`)) errors.push("issue count missing from the page");
} finally {
  server.close();
}
if (errors.length) {
  console.error(`page errors: ${errors.join(" | ")}`);
  process.exit(1);
}
console.log(`live render ok: ${outDir}/live-desktop.png, ${outDir}/live-evidence.png`);
process.exit(0);
