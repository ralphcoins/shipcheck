#!/usr/bin/env node
/**
 * Fail when the committed Custom UI bundle does not match a fresh build. The
 * page shipped inside Jira is static/app, so a bundle built before the last UI
 * edit is a deploy of old code that every other check would still pass.
 */
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.join(__dirname, "..");
const committed = path.join(root, "static", "app");
const fresh = fs.mkdtempSync(path.join(os.tmpdir(), "shipcheck-ui-"));

try {
  execFileSync(process.execPath, [path.join(__dirname, "build-ui.mjs"), "--out", fresh], { cwd: root, stdio: "pipe" });
  const files = ["app.js", "index.html", "styles.css"];
  const stale = files.filter((name) => {
    const a = path.join(committed, name);
    const b = path.join(fresh, name);
    if (!fs.existsSync(a) || !fs.existsSync(b)) return true;
    return !fs.readFileSync(a).equals(fs.readFileSync(b));
  });
  if (stale.length) {
    console.error(`bundle: static/app is stale (${stale.join(", ")}). Run npm run build:ui and commit it.`);
    process.exit(1);
  }
  console.log("bundle: static/app matches a fresh build of ui/");
} finally {
  fs.rmSync(fresh, { recursive: true, force: true });
}
