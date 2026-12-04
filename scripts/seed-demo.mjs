#!/usr/bin/env node
/**
 * Seed a realistic release on a Jira Cloud site for the demo and the end-to-end
 * pass. Never prints the token. Reads credentials from the environment:
 *
 *   JIRA_SITE=https://shipcheck-demo.atlassian.net
 *   JIRA_EMAIL=...        (defaults to FORGE_EMAIL)
 *   JIRA_TOKEN=...        (defaults to FORGE_API_TOKEN)
 *
 * `--dry-run` prints the calls it would make and exits.
 */
import process from "node:process";

const SITE = (process.env.JIRA_SITE ?? "").replace(/\/$/, "");
const EMAIL = process.env.JIRA_EMAIL ?? process.env.FORGE_EMAIL ?? "";
const TOKEN = process.env.JIRA_TOKEN ?? process.env.FORGE_API_TOKEN ?? "";
const DRY = process.argv.includes("--dry-run");

if (!DRY && (!SITE || !EMAIL || !TOKEN)) {
  console.error("Set JIRA_SITE, JIRA_EMAIL (or FORGE_EMAIL) and JIRA_TOKEN (or FORGE_API_TOKEN).");
  process.exit(2);
}

const auth = DRY ? "" : `Basic ${Buffer.from(`${EMAIL}:${TOKEN}`).toString("base64")}`;

async function api(method, path, body) {
  const url = `${SITE}${path}`;
  if (DRY) {
    console.log(`${method} ${path}${body ? ` ${JSON.stringify(body).slice(0, 160)}` : ""}`);
    if (method === "GET" && path.includes("/versions")) return [];
    if (method === "GET") return { id: "dry", key: "DRY" };
    return { id: "dry", key: `DRY-${Math.floor(Math.random() * 1000)}` };
  }
  const response = await fetch(url, {
    method,
    headers: { authorization: auth, accept: "application/json", "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path} → HTTP ${response.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : {};
}

const RELEASE = {
  version: "2.4",
  releaseDate: "2026-12-20",
  startDate: "2026-12-01",
};

const ISSUES = [
  { local: "retry", summary: "Retry abandoned payment intents", type: "Story", priority: "Medium", status: "In Progress", estimate: 14400, staleDays: 12 },
  { local: "coupon", summary: "Checkout drops the coupon on retry", type: "Bug", priority: "Highest", status: "To Do", estimate: null, unassigned: true },
  { local: "idempotency", summary: "Add idempotency key to the charge endpoint", type: "Task", priority: "High", status: "Done", estimate: 7200 },
  { local: "refund", summary: "Refund flow tolerates a partial capture", type: "Story", priority: "Medium", status: "In Progress", estimate: 21600, blockedBy: "ledger" },
  { local: "docs", summary: "Document the new webhook retry policy", type: "Story", priority: "Low", status: "To Do", estimate: null, unassigned: true },
  { local: "metrics", summary: "Backfill the retry metrics dashboard", type: "Task", priority: "Medium", status: "Done", estimate: 3600 },
  { local: "receipt", summary: "Fix the missing currency on the receipt email", type: "Bug", priority: "High", status: "Done", estimate: 1800 },
  { local: "killswitch", summary: "Add a kill switch for the retry worker", type: "Story", priority: "Medium", status: "To Do", estimate: 7200 },
  { local: "ledger", summary: "Ledger v2 partial capture support", type: "Task", priority: "High", status: "In Progress", estimate: 10800, project: "PLAT" },
];

function isoDaysAgo(days) {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

async function findProject(key) {
  if (DRY) return null;
  try {
    const project = await api("GET", `/rest/api/3/project/${key}`);
    return project?.key === key ? project : null;
  } catch (error) {
    if (String(error.message).includes("404")) return null;
    throw error;
  }
}

async function createProject(key, name, leadAccountId) {
  return api("POST", "/rest/api/3/project", {
    key,
    name,
    projectTypeKey: "software",
    projectTemplateKey: "com.pyxis.greenhopper.jira:gh-simplified-agility-scrum",
    leadAccountId,
    description: "Demo release for ShipCheck",
  });
}

async function waitForProject(key) {
  if (DRY) return { id: "dry", key };
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const project = await findProject(key);
    if (project) return project;
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  throw new Error(`project ${key} did not appear`);
}

async function findVersion(projectId, name) {
  const versions = await api("GET", `/rest/api/3/project/${projectId}/versions`).catch(() => []);
  return (versions ?? []).find((v) => v.name === name) ?? null;
}

async function ensureVersion(projectId) {
  const existing = await findVersion(projectId, RELEASE.version);
  if (existing) return existing;
  return api("POST", "/rest/api/3/version", {
    name: RELEASE.version,
    projectId,
    startDate: RELEASE.startDate,
    releaseDate: RELEASE.releaseDate,
    released: false,
    description: "Checkout reliability release",
  });
}

async function setStatus(key, wanted) {
  if (wanted === "To Do") return;
  const data = await api("GET", `/rest/api/3/issue/${key}/transitions`).catch(() => ({ transitions: [] }));
  const match = (data.transitions ?? []).find((t) => (t.to?.name ?? "").toLowerCase() === wanted.toLowerCase());
  if (!match) {
    console.log(`  no transition to "${wanted}" for ${key} (available: ${(data.transitions ?? []).map((t) => t.to?.name).join(", ")})`);
    return;
  }
  await api("POST", `/rest/api/3/issue/${key}/transitions`, { transition: { id: match.id } });
  console.log(`  ${key} → ${wanted}`);
}

async function setEstimate(key, seconds) {
  const hours = `${Math.round(seconds / 3600)}h`;
  for (const payload of [{ fields: { timetracking: { originalEstimate: hours } } }, { fields: { timeoriginalestimate: seconds } }]) {
    try {
      await api("PUT", `/rest/api/3/issue/${key}`, payload);
      console.log(`  ${key} estimate ${hours}`);
      return;
    } catch (error) {
      if (!String(error.message).includes("400")) throw error;
    }
  }
  console.log(`  ${key} estimate skipped: the field is not on the edit screen of this project`);
}

async function findIssue(jql) {
  if (DRY) return null;
  const result = await api("GET", `/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&maxResults=1&fields=key,summary`);
  return result.issues?.[0] ?? null;
}

async function main() {
  const me = DRY ? { accountId: "dry-account" } : await api("GET", "/rest/api/3/myself");
  console.log(`seeding on ${SITE || "(dry run)"} as ${me.displayName ?? me.accountId}`);

  let ship = await findProject("SHIP");
  if (!ship) ship = await createProject("SHIP", "ShipCheck Demo", me.accountId);
  ship = await waitForProject("SHIP");
  let plat = await findProject("PLAT").catch(() => null);
  if (!plat) {
    plat = await createProject("PLAT", "Platform Ledger", me.accountId).catch(() => null);
    if (plat) plat = await waitForProject("PLAT").catch(() => null);
  }
  if (plat) console.log(`projects: SHIP (${ship.id}) and PLAT (${plat.id})`);
  else console.log(`project: SHIP (${ship.id}) only — cross-project blocker will stay inside SHIP`);

  const version = await ensureVersion(Number(ship.id));
  console.log(`version ${version.name} (id ${version.id})`);

  const created = {};
  for (const issue of ISSUES) {
    const target = issue.project === "PLAT" ? plat : ship;
    if (!target) continue;
    const needle = issue.summary.replace(/["\\]/g, "").split(" ").slice(0, 5).join(" ");
    const existing = await findIssue(`project = "${target.key}" AND summary ~ "${needle}"`).catch(() => null);
    if (existing) {
      created[issue.local] = existing.key;
      console.log(`exists ${existing.key} ${issue.summary}`);
      await setStatus(existing.key, issue.status);
      continue;
    }
    const fields = {
      project: { key: target.key },
      summary: issue.summary,
      issuetype: { name: issue.type },
      priority: { name: issue.priority },
      ...(issue.project === "PLAT" ? {} : { fixVersions: [{ id: String(version.id) }] }),
      ...(issue.unassigned ? {} : { assignee: { accountId: me.accountId } }),
    };
    const result = await api("POST", "/rest/api/3/issue", { fields });
    created[issue.local] = result.key;
    console.log(`created ${result.key} ${issue.summary}`);
    await setStatus(result.key, issue.status);
    if (issue.estimate) await setEstimate(result.key, issue.estimate);
  }

  const refund = created.refund;
  const ledger = created.ledger;
  if (refund && ledger) {
    // In the create call, inwardIssue is the issue that BLOCKS and outwardIssue is
    // the issue that is blocked: inwardIssue=PLAT, outwardIssue=SHIP reads
    // "SHIP is blocked by PLAT" on the SHIP issue, whose payload then carries
    // inwardIssue=PLAT. An earlier version of this script passed them the other
    // way round, which made SHIP "block" PLAT; a link like that is removed first.
    const existing = await api("GET", `/rest/api/3/issue/${refund}?fields=issuelinks`);
    for (const link of existing.fields?.issuelinks ?? []) {
      if (link.type?.name === "Blocks" && link.outwardIssue?.key === ledger) {
        await api("DELETE", `/rest/api/3/issueLink/${link.id}`);
        console.log(`removed reversed link ${link.id}: ${refund} blocks ${ledger}`);
      }
    }
    const current = await api("GET", `/rest/api/3/issue/${refund}?fields=issuelinks`);
    const already = (current.fields?.issuelinks ?? []).some((link) => link.type?.name === "Blocks" && link.inwardIssue?.key === ledger);
    if (!already) {
      await api("POST", "/rest/api/3/issueLink", {
        type: { name: "Blocks" },
        inwardIssue: { key: ledger },
        outwardIssue: { key: refund },
      });
    }
    console.log(`linked ${refund} is blocked by ${ledger}`);
  }

  console.log(`\nopen ${SITE}/jira/software/projects/SHIP and look for ShipCheck in the project navigation.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
