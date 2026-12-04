const test = require("node:test");
const assert = require("node:assert/strict");
const { build } = require("esbuild");

test("Forge entrypoints bundle and export callable handlers", async () => {
  for (const [entry, names] of [
    ["src/index.js", ["resolver"]],
    ["src/actions.js", ["checkRelease", "whatsChanged", "fileBlockers", "writeRecord"]],
  ]) {
    const result = await build({ entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false, target: "node24", logLevel: "silent" });
    const loaded = { exports: {} };
    new Function("module", "exports", "require", result.outputFiles[0].text)(loaded, loaded.exports, require);
    for (const name of names) assert.equal(typeof loaded.exports[name], "function", `${entry}.${name}`);
  }
});
