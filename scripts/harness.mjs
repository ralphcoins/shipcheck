import { writeFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { outDir, PORT, buildHarness, serve } from "./ui-harness.mjs";

async function shoot() {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const errors = [];
  const shots = [];

  for (const [name, viewport] of [
    ["desktop", { width: 1280, height: 940 }],
    ["narrow", { width: 420, height: 900 }],
  ]) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 2 });
    page.on("pageerror", (error) => errors.push(`${name}: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(`${name}: console ${message.text()}`);
    });
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "networkidle" });
    await page.waitForSelector(".verdict-state", { timeout: 10_000 });
    const text = await page.locator("body").innerText();
    await page.screenshot({ path: resolve(outDir, `shot-${name}.png`), fullPage: true });
    if (name === "desktop") {
      await page.locator("#record").click();
      await page.waitForSelector(".notice, .notice.error", { timeout: 10_000 });
      await page.screenshot({ path: resolve(outDir, "shot-record.png"), fullPage: true });
      const details = page.locator("details.gate-evidence").first();
      if (await details.count()) await details.click();
      await page.screenshot({ path: resolve(outDir, "shot-evidence.png"), fullPage: true });
      // The evidence list is the part that breaks when the resolver's shape
      // drifts from the page's, so check an item actually rendered.
      const evidenceText = await page.locator(".evidence-list").first().innerText().catch(() => "");
      if (!/is blocked by/.test(evidenceText)) errors.push(`evidence list rendered: ${JSON.stringify(evidenceText.slice(0, 120))}`);
      if (/undefined/.test(evidenceText)) errors.push("evidence list rendered the word undefined");

      // The clean state: switch the version picker to 2.5 and let the mock answer.
      await page.selectOption("#version", "43");
      await page.waitForSelector(".verdict.ready", { timeout: 10_000 });
      await page.screenshot({ path: resolve(outDir, "shot-ready.png"), fullPage: true });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (overflow > 1) errors.push(`horizontal overflow ${overflow}px in the ready state`);
    }
    shots.push({ name, text });
    await page.close();
  }
  await browser.close();
  return { errors, shots };
}

// scripts/render-live.mjs leaves its payload here; the harness tests the fixture path.
await rm(resolve(outDir, "live.json"), { force: true });
await buildHarness();
const server = await serve();
let result;
try {
  result = await shoot();
} finally {
  server.close();
}

for (const shot of result.shots) {
  await writeFile(resolve(outDir, `text-${shot.name}.txt`), shot.text, "utf8");
}
const overflowDesktop = result.shots.find((s) => s.name === "desktop");
const required = ["ShipCheck", "Not ready to ship", "Unresolved blockers", "Write decision record"];
const missing = required.filter((needle) => !result.shots[0].text.includes(needle));
if (/undefined/.test(result.shots[0].text)) missing.push("the word undefined anywhere in the page");
if (missing.length) {
  console.error(`missing from rendered page: ${missing.join(", ")}`);
}
if (result.errors.length) {
  console.error(`page errors: ${result.errors.join(" | ")}`);
}
console.log(`harness ok: ${result.shots.length} screenshots, ${result.errors.length} page errors, ${missing.length} missing strings`);
process.exit(missing.length || result.errors.length ? 1 : 0);
