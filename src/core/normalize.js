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
 * Jira's issue links are directional by phrase, and a link entry names the slot
 * the *other* issue sits in. So the description that applies to this issue is
 * the opposite one: a link whose outward issue is present means this issue holds
 * the inward slot and reads "is blocked by" that issue. Confirmed against a live
 * Cloud site: creating a link with inwardIssue = A, outwardIssue = B makes A
 * read "is blocked by B", and A's payload shows B as its outward issue.
 */
function blockerLinks(issue, phrases) {
  const links = issue?.fields?.issuelinks ?? [];
  const out = [];
  const add = (other, direction) => {
    if (!other) return;
    out.push({
      key: other.key,
      summary: other.fields?.summary ?? "",
      statusCategory: other.fields?.status?.statusCategory?.name ?? "Unknown",
      direction,
    });
  };
  const types = phrases.types ?? [];
  for (const link of links) {
    const type = link.type ?? {};
    // A type counts as a blocking type when its inward phrase says so or its
    // name is one a site has renamed the description of.
    const blockingType = phrases.phrases.includes(type.inward) || types.includes(type.name);
    if (blockingType) add(link.outwardIssue, "inward");
    if (phrases.phrases.includes(type.outward)) add(link.inwardIssue, "outward");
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
