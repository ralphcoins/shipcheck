import fixture from "../test/fixtures/version-2.4.json";
import { normalizeIssue, normalizeVersion } from "../src/core/normalize.js";
import { evaluateGates } from "../src/core/gates.js";
import { computeVerdict } from "../src/core/verdict.js";
import { snapshotDigest, diffRuns } from "../src/core/digest.js";
import { DEFAULT_POLICY } from "../src/core/policy.js";
import { toViewModel } from "../src/core/view.js";

const SITE = "https://acme.atlassian.net";
const NOW = new Date("2026-12-03T09:41:00.000Z");

function buildCleanRun() {
  const version = normalizeVersion({ id: "43", name: "2.5", released: false, releaseDate: "2027-01-22", startDate: "2026-12-10" }, "PROJ");
  const done = { name: "Done", statusCategory: { key: "done", name: "Done" } };
  const issues = fixture.issues.map((issue) =>
    normalizeIssue(
      {
        ...issue,
        fields: {
          ...issue.fields,
          status: done,
          assignee: { accountId: "acc-1", displayName: "Sam" },
          timeoriginalestimate: 3600,
          issuelinks: [],
        },
      },
      DEFAULT_POLICY,
    ),
  );
  const gates = evaluateGates({ version, issues, now: NOW, policy: DEFAULT_POLICY });
  return {
    project: "PROJ",
    version: version.name,
    verdict: computeVerdict(gates),
    digest: snapshotDigest({ version, issues }),
    checkedAt: NOW.toISOString(),
    issueCount: issues.length,
    policy: DEFAULT_POLICY,
    saved: { recordPageId: "778201", followupKey: null },
    gates,
    diff: null,
  };
}

function buildRun() {
  const version = normalizeVersion(fixture.version, "PROJ");
  const issues = fixture.issues.map((issue) => normalizeIssue(issue, DEFAULT_POLICY));
  const gates = evaluateGates({ version, issues, now: NOW, policy: DEFAULT_POLICY });
  const verdict = computeVerdict(gates);
  const digest = snapshotDigest({ version, issues });
  const previous = {
    at: "2026-12-02T17:05:00.000Z",
    gates: gates.map((g) =>
      g.id === "blockers"
        ? { ...g, status: "fail", findings: [{ issue: "PROJ-103" }] }
        : g.id === "estimates"
          ? { ...g, status: "fail" }
          : g,
    ),
  };
  return {
    project: "PROJ",
    version: version.name,
    verdict,
    digest,
    checkedAt: NOW.toISOString(),
    issueCount: issues.length,
    policy: DEFAULT_POLICY,
    saved: { recordPageId: null, followupKey: null },
    gates,
    diff: diffRuns(previous, { gates, at: NOW.toISOString() }),
  };
}

export const __mock = {
  delayMs: 0,
};

/**
 * scripts/render-live.mjs serves a `live.json` beside this bundle: the resolver's
 * own answers for a real Jira site. When it is there the page renders that
 * instead of the fixture, so the screenshots carry the site's numbers.
 */
const liveReady = fetch("/live.json")
  .then((response) => (response.ok ? response.json() : null))
  .catch(() => null);

export async function invoke(command, payload) {
  if (__mock.delayMs) await new Promise((r) => setTimeout(r, __mock.delayMs));
  const live = await liveReady;
  if (live) {
    if (command === "bootstrap") return live.bootstrap;
    if (command === "runCheck") return live.run;
    if (command === "writeRecord") {
      return {
        created: true,
        pageUrl: `${live.bootstrap.siteUrl}/wiki/pages/0`,
        title: `Release record: ${live.bootstrap.projectKey} ${live.run.version.name}`,
        version: 1,
      };
    }
    if (command === "fileBlockers") return { filed: false, alreadyFiled: false, reason: "not in this render" };
  }
  if (command === "bootstrap") {
    return {
      projectKey: "PROJ",
      versions: [
        { ...normalizeVersion(fixture.version, "PROJ") },
        { ...normalizeVersion({ id: "41", name: "2.3", released: true, releaseDate: "2026-11-14" }, "PROJ") },
        { ...normalizeVersion({ id: "43", name: "2.5", released: false, releaseDate: "2027-01-22" }, "PROJ") },
      ],
      spaces: [
        { id: "1001", key: "ENG", name: "Engineering" },
        { id: "1002", key: "OPS", name: "Operations" },
      ],
      siteUrl: SITE,
    };
  }
  if (command === "runCheck") {
    const run = String(payload?.versionId) === "43" ? buildCleanRun() : buildRun();
    return toViewModel({ ...run, projectKey: "PROJ", generatedAt: run.checkedAt, siteUrl: SITE });
  }
  if (command === "writeRecord") {
    return { created: false, pageUrl: `${SITE}/wiki/pages/778201`, title: "Release record: PROJ 2.4", version: 3 };
  }
  if (command === "fileBlockers") {
    return { filed: true, alreadyFiled: false, key: "PROJ-120", url: `${SITE}/browse/PROJ-120` };
  }
  throw new Error(`mock: unknown command ${command}`);
}

export const view = {
  async getContext() {
    const live = await liveReady;
    const key = live?.bootstrap?.projectKey ?? "PROJ";
    return { extension: { project: { key, id: "10000", type: "software" } }, platform: "mac" };
  },
};
