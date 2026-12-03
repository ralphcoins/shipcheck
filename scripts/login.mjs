#!/usr/bin/env node
/**
 * One-time browser login for verification and recording.
 *
 * Run this yourself in the terminal. It asks for your Atlassian email, your
 * password (hidden, never echoed and never stored) and, if Atlassian asks for
 * one, the verification code. The password stays in this process; what is saved
 * is a browser session cookie at ~/.capy/work/bounty-hunter/codegeist/.auth/
 * state.json (mode 600, outside the repository, deleted with `--forget`).
 *
 *   node scripts/login.mjs [site]
 *
 * It exits 0 when the site is reached signed in, 1 otherwise.
 */
import readline from "node:readline";
import { mkdir, chmod, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const authDir = resolve(root, "../../.auth");
const statePath = resolve(authDir, "state.json");
const SITE = (process.argv[2] ?? process.env.JIRA_SITE ?? "https://one-atlas-liti.atlassian.net").replace(/\/$/, "");

if (process.argv.includes("--forget")) {
  await rm(statePath, { force: true });
  console.log("saved session deleted");
  process.exit(0);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
const hidden = () => {
  const write = rl._writeToOutput.bind(rl);
  rl._writeToOutput = (text) => {
    if (text.includes("\n")) write(text);
  };
  return () => {
    rl._writeToOutput = write;
  };
};
const ask = (question, secret = false) =>
  new Promise((resolveAnswer) => {
    process.stdout.write(question);
    const restore = secret ? hidden() : null;
    rl.question("", (answer) => {
      if (restore) restore();
      process.stdout.write("\n");
      resolveAnswer(answer.trim());
    });
  });

async function visible(page, selectors, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    for (const selector of selectors) {
      const locator = page.locator(selector).first();
      if ((await locator.count()) > 0 && (await locator.isVisible().catch(() => false))) return locator;
    }
    await page.waitForTimeout(250);
  }
  return null;
}

async function main() {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  await page.goto(`${SITE}/`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2000);

  if (page.url().includes("id.atlassian.com")) {
    const email = await ask("Atlassian email: ");
    const emailField = await visible(page, ["input#username", 'input[name="username"]', 'input[type="email"]'], 15000);
    if (!emailField) throw new Error("could not find the email field on the Atlassian login page");
    await emailField.fill(email);
    await page.locator("#login-submit, button[type=submit]").first().click();

    const passwordField = await visible(page, ["input#password", 'input[type="password"]'], 20000);
    if (!passwordField) throw new Error("could not find the password field");
    const password = await ask("Atlassian password (not shown): ", true);
    await passwordField.fill(password);
    await page.locator("#login-submit, button[type=submit]").first().click();
    await page.waitForTimeout(4000);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const otp = await visible(page, ["input#two-step-verification-code", "input[name=otp]", 'input[autocomplete="one-time-code"]', 'input[inputmode="numeric"]'], 3000);
      if (!otp) break;
      const code = await ask("Verification code (email or authenticator): ");
      await otp.fill(code);
      await page.locator("#login-submit, button[type=submit]").first().click();
      await page.waitForTimeout(4000);
    }
  }

  await page.waitForTimeout(3000);
  if (!page.url().startsWith(SITE)) {
    throw new Error(`still at ${page.url()} — the sign-in did not complete`);
  }

  const body = await page.locator("body").innerText().catch(() => "");
  if (/captcha|verify you are human/i.test(body)) {
    throw new Error("Atlassian asked for a human check that cannot be answered in a terminal; use the cookie option");
  }

  await mkdir(authDir, { recursive: true });
  await context.storageState({ path: statePath });
  await chmod(statePath, 0o600);
  await writeFile(resolve(authDir, "site.txt"), `${SITE}\n`, "utf8");
  await browser.close();
  rl.close();
  console.log(`signed in to ${SITE}; session saved for the verification and the recording`);
}

main().catch(async (error) => {
  console.error(`login failed: ${error.message}`);
  rl.close();
  process.exit(1);
});
