const test = require("node:test");
const assert = require("node:assert/strict");
const { build } = require("esbuild");
const fixture = require("./fixtures/version-2.4.json");

test("bundled Forge handlers execute with authenticated APIs and KVS", async () => {
  const values = new Map();
  const requests = [];
  const response = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
  const request = async (path, init = {}) => {
    requests.push([path, init.method || "GET"]);
    if (path.includes("/versions")) return response([fixture.version]);
    if (path.includes("/search/jql")) return response({ issues: fixture.issues });
    if (path.endsWith("/issuetype")) return response([{ name: "Bug" }, { name: "Task" }]);
    if (path.includes("/priority")) return response([{ name: "High" }, { name: "Highest" }]);
    if (path.includes("/serverInfo")) return response({ baseUrl: "https://example.atlassian.net" });
    if (path.includes("/spaces")) return response({ results: [{ id: "1", key: "ENG", name: "Engineering" }] });
    if (path.includes("/issuetypes")) return response({ issueTypes: [{ name: "Task" }] });
    if (path === "/rest/api/3/issue") return response({ id: "123", key: "PROJ-120" });
    if (path.includes("/wiki/api/v2/pages") && !init.method) return response({ results: [] });
    if (path.includes("/wiki/api/v2/pages")) return response({ id: "456", version: { number: 1 }, _links: { webui: "/spaces/ENG/pages/456" } });
    throw new Error(`Unexpected request: ${path}`);
  };
  const stubs = {
    "@forge/api": {
      asUser: () => ({ requestJira: request, requestConfluence: request }),
      route: (strings, ...args) => strings.reduce((s, part, i) => s + part + (args[i] ?? ""), ""),
    },
    "@forge/kvs": { kvs: { get: async (key) => values.get(key), set: async (key, value) => values.set(key, value) } },
    "@forge/bridge": {},
  };
  async function load(entry) {
    const result = await build({ entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false, target: "node24", external: Object.keys(stubs), logLevel: "silent" });
    const loaded = { exports: {} };
    const stubRequire = (name) => Object.hasOwn(stubs, name) ? stubs[name] : require(name);
    new Function("module", "exports", "require", result.outputFiles[0].text)(loaded, loaded.exports, stubRequire);
    return loaded.exports;
  }
  const { resolver } = await load("src/index.js");
  const payload = { projectKey: "PROJ", versionId: "42" };
  for (const functionKey of ["bootstrap", "runCheck", "writeRecord", "fileBlockers"]) {
    const result = await resolver({ call: { functionKey, payload }, context: {} });
    assert.ok(result, `${functionKey} returned a result`);
    if (functionKey === "runCheck") assert.equal(result.gates.length, 6);
  }
  const actions = await load("src/actions.js");
  for (const name of ["checkRelease", "whatsChanged", "fileBlockers", "writeRecord"]) {
    const result = JSON.parse(await actions[name](payload, {}));
    assert.equal(result.ok, true, `${name}: ${result.error || ""}`);
  }
  assert.ok(requests.length > 0);
  assert.ok(values.size > 0);
});
