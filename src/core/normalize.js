/**
 * Turn Jira REST payloads into the small shapes the gates reason about.
 * Nothing here calls the network, so every mapping is testable offline.
 */

/**
 * Jira's status category key is stable across languages; the name is not, so the
 * gates compare the canonical name derived from the key.
 */
const CATEGORY_BY_KEY = { new: "To Do", indeterminate: "In Progress", done: "Done" };

function statusCategoryOf(issue) {
  const status = issue?.fields?.status;
  const key = status?.statusCategory?.key;
  return CATEGORY_BY_KEY[key] ?? status?.statusCategory?.name ?? "Unknown";
}

function priorityOf(issue) {
  return issue?.fields?.priority?.name ?? null;
}

function assigneeOf(issue) {
  const a = issue?.fields?.assignee;
  if (!a) return null;
  return { displayName: a.displayName ?? a.accountId ?? "unknown", accountId: a.accountId ?? null };
}

/**
 * Each entry in an issue's own `issuelinks` names the OTHER issue, in the slot
 * that other issue occupies: `inwardIssue` or `outwardIssue`. The description
 * that applies to *this* issue toward that issue is the one of the same name on
 * the link type. So on a "Blocks" link (inward "is blocked by", outward
 * "blocks"):
 *
 *   - `inwardIssue: X`  -> type.inward  -> this issue "is blocked by" X
 *   - `outwardIssue: X` -> type.outward -> this issue "blocks" X
 *
 * Checked against real payloads from a Cloud site (see
 * test/fixtures/real-links-seed-as-created.json): SHIP-4 carries
 * `outwardIssue: PLAT-33510` and the page reads "SHIP-4 blocks PLAT-33510";
 * PLAT-33510 carries `inwardIssue: SHIP-4` and reads "is blocked by SHIP-4".
 *
 * Direction is therefore taken from the link type's own inward and outward
 * wording, so a custom type that says "is blocked by" on its outward side works
 * too. A type listed in `blockerLinkTypes` whose wording has been renamed
 * (neither side matches a blocker phrase) falls back to the built-in
 * convention for that type: the inward side is the blocked side.
 */
function blockerLinks(issue, phrases) {
  const links = issue?.fields?.issuelinks ?? [];
  const out = [];
  const add = (other, direction) => {
    if (!other) return;
    const key = other.fields?.status?.statusCategory?.key;
    out.push({
      key: other.key,
      summary: other.fields?.summary ?? "",
      statusCategory: CATEGORY_BY_KEY[key] ?? other.fields?.status?.statusCategory?.name ?? "Unknown",
      direction,
    });
  };
  const wording = phrases.phrases ?? [];
  const types = phrases.types ?? [];
  for (const link of links) {
    const type = link.type ?? {};
    const inwardSaysBlocked = wording.includes(type.inward);
    const outwardSaysBlocked = wording.includes(type.outward);
    if (inwardSaysBlocked) add(link.inwardIssue, "inward");
    if (outwardSaysBlocked) add(link.outwardIssue, "outward");
    if (!inwardSaysBlocked && !outwardSaysBlocked && types.includes(type.name)) add(link.inwardIssue, "inward");
  }
  return out;
}

function normalizeIssue(issue, policy) {
  const fields = issue?.fields ?? {};
  return {
    key: issue?.key ?? "",
    summary: fields.summary ?? "",
    type: fields.issuetype?.name ?? "Unknown",
    status: fields.status?.name ?? "Unknown",
    statusCategory: statusCategoryOf(issue),
    priority: priorityOf(issue),
    assignee: assigneeOf(issue),
    updated: fields.updated ?? null,
    created: fields.created ?? null,
    estimateSeconds: typeof fields.timeoriginalestimate === "number" ? fields.timeoriginalestimate : null,
    labels: Array.isArray(fields.labels) ? fields.labels : [],
    blockers: blockerLinks(issue, { phrases: policy.blockerLinkPhrases, types: policy.blockerLinkTypes ?? [] }).filter(
      (link) => link.statusCategory !== policy.doneCategory,
    ),
    outboundLinks: (fields.issuelinks ?? []).length,
  };
}

function normalizeVersion(version, projectKey) {
  return {
    id: version?.id ?? "",
    name: version?.name ?? "",
    projectKey,
    released: Boolean(version?.released),
    archived: Boolean(version?.archived),
    startDate: version?.startDate ?? null,
    releaseDate: version?.releaseDate ?? null,
    description: version?.description ?? "",
  };
}

module.exports = { normalizeIssue, normalizeVersion, blockerLinks, statusCategoryOf };
