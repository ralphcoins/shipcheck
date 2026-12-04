const test = require("node:test");
const assert = require("node:assert/strict");
const real = require("./fixtures/real-links-seed-as-created.json");
const { normalizeIssue } = require("../src/core/normalize");
const { DEFAULT_POLICY } = require("../src/core/policy");

/**
 * Real payloads captured from the demo site right after the seed script created
 * link 59300 (type Blocks, inward "is blocked by", outward "blocks"). Jira's own
 * page read "SHIP-4 blocks PLAT-33510", and the two payloads agree: the entry
 * naming the OTHER issue as outwardIssue means "this issue blocks it".
 */
test("real payload: SHIP-4 blocks PLAT-33510, so SHIP-4 is not blocked by it", () => {
  const ship4 = real.issues["SHIP-4"];
  const link = ship4.fields.issuelinks[0];
  assert.equal(link.outwardIssue.key, "PLAT-33510");
  assert.equal(link.inwardIssue, undefined);
  assert.equal(link.type.outward, "blocks");
  assert.deepEqual(normalizeIssue(ship4, DEFAULT_POLICY).blockers, []);
});

test("real payload: PLAT-33510 is blocked by SHIP-4", () => {
  const plat = real.issues["PLAT-33510"];
  const link = plat.fields.issuelinks[0];
  assert.equal(link.inwardIssue.key, "SHIP-4");
  assert.equal(link.type.inward, "is blocked by");
  const blockers = normalizeIssue(plat, DEFAULT_POLICY).blockers;
  assert.deepEqual(blockers.map((b) => b.key), ["SHIP-4"]);
});

test("an inwardIssue on a Blocks link means this issue is blocked by it", () => {
  const issue = {
    key: "SHIP-4",
    fields: {
      issuelinks: [
        {
          type: { name: "Blocks", inward: "is blocked by", outward: "blocks" },
          inwardIssue: { key: "PLAT-33510", fields: { summary: "Ledger", status: { statusCategory: { key: "indeterminate", name: "In Progress" } } } },
        },
      ],
    },
  };
  const blockers = normalizeIssue(issue, DEFAULT_POLICY).blockers;
  assert.deepEqual(blockers.map((b) => b.key), ["PLAT-33510"]);
  assert.equal(blockers[0].statusCategory, "In Progress");
});

test("a custom type that says 'is blocked by' on its outward side is read from its own wording", () => {
  const issue = {
    key: "A-1",
    fields: {
      issuelinks: [
        {
          type: { name: "Dependency", inward: "is depended on by", outward: "is blocked by" },
          outwardIssue: { key: "B-2", fields: { status: { statusCategory: { key: "new" } } } },
        },
        {
          type: { name: "Dependency", inward: "is depended on by", outward: "is blocked by" },
          inwardIssue: { key: "C-3", fields: { status: { statusCategory: { key: "new" } } } },
        },
      ],
    },
  };
  assert.deepEqual(normalizeIssue(issue, DEFAULT_POLICY).blockers.map((b) => b.key), ["B-2"]);
});

test("a renamed Blocks description falls back to the inward side only", () => {
  const issue = {
    key: "A-1",
    fields: {
      issuelinks: [
        { type: { name: "Blocks", inward: "waits for", outward: "holds up" }, inwardIssue: { key: "B-2", fields: { status: { statusCategory: { key: "new" } } } } },
        { type: { name: "Blocks", inward: "waits for", outward: "holds up" }, outwardIssue: { key: "C-3", fields: { status: { statusCategory: { key: "new" } } } } },
      ],
    },
  };
  assert.deepEqual(normalizeIssue(issue, DEFAULT_POLICY).blockers.map((b) => b.key), ["B-2"]);
});

test("a blocker is done by status category key, whatever the localised name says", () => {
  const issue = {
    key: "A-1",
    fields: {
      issuelinks: [
        {
          type: { name: "Blocks", inward: "is blocked by", outward: "blocks" },
          inwardIssue: { key: "B-2", fields: { status: { statusCategory: { key: "done", name: "Terminé" } } } },
        },
      ],
    },
  };
  assert.deepEqual(normalizeIssue(issue, DEFAULT_POLICY).blockers, []);
});

const after = require("./fixtures/real-links-seed-fixed.json");

/**
 * The same two issues after seed-demo.mjs re-linked them with inwardIssue=PLAT-33510
 * and outwardIssue=SHIP-4. Jira's page now reads "SHIP-4 is blocked by PLAT-33510".
 */
test("real payload after the re-link: SHIP-4 is blocked by PLAT-33510, and not the reverse", () => {
  const ship4 = after.issues["SHIP-4"];
  const plat = after.issues["PLAT-33510"];
  assert.equal(ship4.fields.issuelinks[0].inwardIssue.key, "PLAT-33510");
  assert.equal(plat.fields.issuelinks[0].outwardIssue.key, "SHIP-4");
  const blockers = normalizeIssue(ship4, DEFAULT_POLICY).blockers;
  assert.deepEqual(blockers.map((b) => b.key), ["PLAT-33510"]);
  assert.equal(blockers[0].statusCategory, "In Progress");
  assert.deepEqual(normalizeIssue(plat, DEFAULT_POLICY).blockers, []);
});
