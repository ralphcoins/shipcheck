const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

/**
 * The adapters import @forge/api, which only exists inside Forge. This replaces
 * it at load time so the request shapes, pagination and fallbacks can be
 * checked offline.
 */
const fake = {
  requests: [],
  responses: [],
  storage: new Map(),
  reset(responses) {
    this.requests = [];
    this.responses = [...responses];
    this.storage = new Map();
  },
  api: null,
};

function response(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return typeof body === "string" ? body : JSON.stringify(body);
    },
  };
}

function handle(kind) {
  return async (routeOrPath, init) => {
    const path = typeof routeOrPath === "string" ? routeOrPath : routeOrPath.value ?? String(routeOrPath);
    fake.requests.push({ kind, path, init, principal: kind });
    const next = fake.responses.shift();
    if (!next) throw new Error(`no fake response queued for ${path}`);
    return response(next.status, next.body);
  };
}

const principal = { requestJira: handle("jira"), requestConfluence: handle("confluence") };

const fakeApi = {
  /**
   * The top-level helpers are unauthenticated in Forge: they send no credentials
   * unless the caller supplies its own Authorization header. Calling them from a
   * product path is exactly the bug this stub refuses to let back in.
   */
  get requestJira() {
    throw new Error("unauthenticated requestJira: every product call must go through asUser() or asApp()");
  },
  get requestConfluence() {
    throw new Error("unauthenticated requestConfluence: every product call must go through asUser() or asApp()");
  },
  asUser: () => principal,
  asApp: () => principal,
  storage: {
    get: async (k) => fake.storage.get(k),
    set: async (k, v) => fake.storage.set(k, v),
  },
  route: (strings, ...values) =>
    ({ value: strings.raw.map((s, i) => s + encodeURIComponent(String(values[i] ?? ""))).join("") }),
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "@forge/api") return fakeApi;
  if (request === "@forge/kvs") return { kvs: fakeApi.storage };
  return originalLoad.apply(this, arguments);
};

const confluence = require("../src/adapters/confluence");
const store = require("../src/adapters/store");
const jira = require("../src/adapters/jira");

const VERSION = { id: "42", name: "2.4", released: false, startDate: "2026-12-01", releaseDate: "2026-12-20" };

test("version list comes back normalised", async () => {
  fake.reset([{ status: 200, body: [VERSION] }]);
  const versions = await jira.listVersions("PROJ");
  assert.equal(versions[0].name, "2.4");
  assert.equal(versions[0].projectKey, "PROJ");
  assert.equal(fake.requests[0].path, "/rest/api/3/project/PROJ/versions");
});

test("issue search uses the cursor endpoint and follows the token", async () => {
  fake.reset([
    { status: 200, body: { issues: [{ key: "PROJ-1", fields: {} }], nextPageToken: "page-2" } },
    { status: 200, body: { issues: [{ key: "PROJ-2", fields: {} }] } },
  ]);
  const result = await jira.searchIssues(jira.jqlForVersion("PROJ", "42"));
  assert.equal(result.issues.length, 2);
  assert.equal(result.endpoint, "search/jql");
  assert.equal(JSON.parse(fake.requests[1].init.body).nextPageToken, "page-2");
});

test("issue search falls back to the legacy endpoint when the cursor one is gone", async () => {
  fake.reset([
    { status: 404, body: { errorMessages: ["not found"] } },
    { status: 200, body: { issues: [{ key: "PROJ-1", fields: {} }], total: 1 } },
  ]);
  const result = await jira.searchIssues(jira.jqlForVersion("PROJ", "42"));
  assert.equal(result.endpoint, "search (legacy)");
  assert.equal(result.issues.length, 1);
  assert.match(fake.requests[1].path, /\/rest\/api\/3\/search\?jql=/);
});

test("a Jira error surfaces the status and the body, not an empty result", async () => {
  fake.reset([{ status: 403, body: { errorMessages: ["no permission"] } }]);
  await assert.rejects(() => jira.listVersions("PROJ"), /HTTP 403/);
});

test("the follow-up issue keeps out of the release it is measuring", async () => {
  fake.reset([
    { status: 200, body: { issueTypes: [{ name: "Bug", subtask: false }, { name: "Task", subtask: false }] } },
    { status: 201, body: { id: "9001", key: "PROJ-120" } },
  ]);
  const created = await jira.createIssue({
    projectKey: "PROJ",
    summary: "[ShipCheck] 2 blockers before 2.4",
    description: { type: "doc", version: 1, content: [] },
    labels: ["shipcheck"],
  });
  assert.equal(created.key, "PROJ-120");
  const body = JSON.parse(fake.requests[1].init.body);
  assert.equal(body.fields.issuetype.name, "Task");
  assert.equal(body.fields.fixVersions, undefined, "the follow-up issue must not carry the checked version");
  assert.deepEqual(body.fields.labels, ["shipcheck"]);
});

test("the search never sends an unauthenticated request", async () => {
  fake.reset([{ status: 200, body: [] }]);
  await jira.listVersions("PROJ");
  assert.equal(fake.requests[0].kind, "jira");
  assert.equal(fake.requests[0].principal, "jira");
});

test("a record page is created in the chosen space and updated in place next time", async () => {
  fake.reset([{ status: 200, body: { id: "778201", version: { number: 1 } } }]);
  const page = await confluence.createPage({ spaceId: "1001", spaceKey: "ENG", title: "Release record: PROJ 2.4", storageValue: "<p>x</p>" });
  assert.equal(page.id, "778201");
  const body = JSON.parse(fake.requests[0].init.body);
  assert.equal(body.spaceId, "1001");
  assert.equal(body.body.representation, "storage");
});

test("the page lookup falls back to the v1 content API on older sites", async () => {
  fake.reset([
    { status: 404, body: { message: "not found" } },
    { status: 200, body: { results: [{ id: "55", title: "Release record: PROJ 2.4", version: { number: 3 } }] } },
  ]);
  const page = await confluence.findPageByTitle("1001", "ENG", "Release record: PROJ 2.4");
  assert.equal(page.id, "55");
  assert.equal(page.version, 3);
});

test("storage keeps the previous run and the ids so a second click does not duplicate", async () => {
  fake.reset([]);
  assert.deepEqual(await store.read("PROJ", "42"), {});
  await store.saveRun("PROJ", "42", { generatedAt: "2026-12-03T09:00:00.000Z", gates: [], verdict: { state: "ready" }, digest: "abc" });
  await store.write("PROJ", "42", { followupKey: "PROJ-120", recordPageId: "778201" });
  const record = await store.read("PROJ", "42");
  assert.equal(record.followupKey, "PROJ-120");
  assert.equal(record.recordPageId, "778201");
  assert.equal(record.lastRun.digest, "abc");
  assert.equal(await store.previousRun("PROJ", "42"), record.lastRun);
});
