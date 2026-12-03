#!/usr/bin/env node
/**
 * The real end-to-end pass, once the owner has signed in with scripts/login.mjs.
 * Opens the ShipCheck project page on the installed site, waits for the Custom
 * UI app to render inside its iframe, and asserts the whole product path:
 * verdict, six gates, evidence, the Confluence record, and the follow-up issue.
 *
 *   node scripts/verify-page.mjs [--record]
 *
 * Screenshots land in .harness/live/. Exits 1 on any missing expectation or
 * page error.
 */
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadState } from "./auth.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const authDir = resolve(root, "../../.auth");
const outDir = resolve(root, ".harness/live");
const statePath = resolve(authDir, "state.json");

const SITE = (process.env.JIRA_SITE ?? (await readFile(resolve(authDir, "site.txt"), "utf8").catch(() => "")) ?? "https://one-atlas-liti.atlassian.net")
  .trim()
  .replace(/\/$/, "");
const { state, source } = await loadState(SITE);
if (!state) {
  console.error("no session: run `node scripts/login.mjs` or set ATLASSIAN_SESSION_TOKEN");
  process.exit(2);
}
console.log(`session: ${source}`);
const PROJECT = process.env.PROJECT_KEY ?? "SHIP";
const VERSION = process.env.VERSION_NAME ?? "2.4";

const { chromium } = await import("playwright");
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch({ args: ["--no-sandbox"] });
const context = await browser.newContext({ storageState: state, viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error") errors.push(message.text());
});

const url = `${SITE}/jira/software/projects/${PROJECT}/apps`;
await page.goto(url, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(3000);

if (!page.url().includes(SITE.replace(/^https?:\/\//, ""))) {
  console.error(`not signed in: landed on ${page.url()}`);
  process.exit(2);
}

// The Forge app lives in an iframe. Find it and wait for the verdict.
let frame = null;
for (let attempt = 0; attempt < 40; attempt += 1) {
  for (const candidate of page.frames()) {
    const text = await candidate.locator("body").innerText().catch(() => "");
    if (text.includes("ShipCheck")) {
      frame = candidate;
      break;
    }
  }
  if (frame) break;
  await page.waitForTimeout(1000);
}
if (!frame) {
  await page.screenshot({ path: resolve(outDir, "no-frame.png"), fullPage: true });
  console.error(`no ShipCheck frame on the page; screenshots in ${outDir}`);
  process.exit(1);
}

const waitFor = async (selector, timeout = 60000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await frame.locator(selector).first().count()) return true;
    await page.waitForTimeout(500);
  }
  return false;
};

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

check("page rendered", true);
check("verdict banner", await waitFor(".verdict-state"));
const verdictText = (await frame.locator(".verdict-state").innerText().catch(() => "")) || "";
check("verdict has a state", /Not ready|at your own risk|Ready/.test(verdictText), verdictText.trim());

const gateCount = await frame.locator(".gate").count();
check("six gates rendered", gateCount === 6, `${gateCount} gates`);

const gateText = await frame.locator(".gates").innerText().catch(() => "");
for (const title of ["Unresolved blockers", "Open high-priority bugs", "Work with no recent activity", "Unassigned work", "Estimates on open work", "Release date"]) {
  check(`gate present: ${title}`, gateText.includes(title));
}

const evidenceButtons = frame.locator("details.gate-evidence");
if (await evidenceButtons.count()) {
  await evidenceButtons.first().click();
  const evidenceText = await frame.locator(".evidence-list").first().innerText().catch(() => "");
  check("evidence lists an issue key", /\b[A-Z][A-Z0-9]+-\d+\b/.test(evidenceText), evidenceText.split("\n")[0] ?? "");
}

await page.screenshot({ path: resolve(outDir, "memo.png"), fullPage: true });

// Write the Confluence record through the app itself.
const record = frame.locator("#record");
if (await record.count()) {
  await record.click();
  await page.waitForSelector("text=/Record (created|updated)/", { timeout: 60000 }).catch(() => {});
  const notice = await frame.locator(".notice").first().innerText().catch(() => "");
  check("record written", /Record (created|updated)/.test(notice), notice.slice(0, 160));
  await page.screenshot({ path: resolve(outDir, "record-notice.png"), fullPage: true });
} else {
  check("record button present", false);
}

// Open the record page from the notice link, if there is one.
const link = frame.locator(".notice a").first();
if (await link.count()) {
  const href = await link.getAttribute("href");
  const recordPage = await context.newPage();
  await recordPage.goto(href, { waitUntil: "domcontentloaded" });
  await recordPage.waitForTimeout(3000);
  const body = await recordPage.locator("body").innerText().catch(() => "");
  check("record page shows the verdict", /Not ready to ship|Ship at your own risk|Ready to ship/.test(body), href ?? "");
  check("record page carries the digest", /[0-9a-f]{12}/.test(body));
  check("record page lists a gate", /Unresolved blockers/.test(body));
  await recordPage.screenshot({ path: resolve(outDir, "record-page.png"), fullPage: true });
  await recordPage.close();
}

// File the follow-up issue.
const file = frame.locator("#file");
if (await file.count()) {
  const disabled = await file.isDisabled();
  if (!disabled) {
    await file.click();
    await page.waitForTimeout(6000);
    const notice = await frame.locator(".notice").first().innerText().catch(() => "");
    check("follow-up issue filed", /Filed [A-Z]+-\d+|Already filed/.test(notice), notice.slice(0, 160));
    await page.screenshot({ path: resolve(outDir, "followup.png"), fullPage: true });
  } else {
    check("follow-up button disabled only when nothing failed", /Nothing to file/.test(await frame.locator(".actions").innerText()));
  }
}

const fullText = await frame.locator("body").innerText().catch(() => "");
await writeFile(resolve(outDir, "app-text.txt"), fullText, "utf8");
check("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
check("app text mentions the digest", /[0-9a-f]{12}/.test(fullText));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed; screenshots in ${outDir}`);
process.exit(failed.length ? 1 : 0);
