#!/usr/bin/env node
/**
 * Replay a captured Jira payload through the real gates, verdict and record
 * renderer — the same code the app runs — and print what the page will say.
 *
 *   node scripts/replay-fixture.mjs test/fixtures/live-ship-2.4.json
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

const file = resolve(process.cwd(), process.argv[2] ?? "test/fixtures/live-ship-2.4.json");
const capture = JSON.parse(await readFile(file, "utf8"));
const version = normalizeVersion(capture.version, capture.project);
const issues = capture.issues.map((issue) => normalizeIssue(issue, DEFAULT_POLICY));
const gates = evaluateGates({ version, issues, now: new Date(), policy: DEFAULT_POLICY });
const verdict = computeVerdict(gates);
const digest = snapshotDigest({ version, issues });

console.log(`captured ${capture.capturedAt} from ${capture.site} (${capture.endpoint})`);
console.log(`${capture.project} ${version.name} — ${issues.length} issues`);
console.log(`verdict: ${verdict.label} (${verdict.state}) — ${verdict.explain}`);
for (const gate of gates) {
  console.log(`  ${gate.status.padEnd(12)} ${gate.title} — ${gate.summary}`);
  for (const item of gate.evidence.slice(0, 4)) console.log(`      · ${item.label}${item.detail ? ` — ${item.detail}` : ""}`);
  if (gate.truncated) console.log(`      · and ${gate.truncated} more`);
}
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
console.log(`record: ${html.length} bytes of storage format, digest ${digest.slice(0, 12)}…`);
if (!html.includes(version.name) || !html.includes(digest)) {
  console.error("record is missing the version or the digest");
  process.exit(1);
}
