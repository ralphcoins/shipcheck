/**
 * Offline manifest check: validate manifest.yml against the same JSON Schema
 * the Forge CLI ships. Full semantic lint (scopes, module references) still
 * needs `forge lint`, which needs a login, so this is the pre-login gate.
 * Skips with a message when the Forge CLI is not installed.
 */
const { execSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
function missing(name) {
  try {
    require.resolve(name);
    return false;
  } catch {
    return true;
  }
}
if (missing("yaml") || missing("ajv")) {
  console.log("manifest: skipped (run npm install first — the schema check needs yaml and ajv)");
  process.exit(0);
}
const YAML = require("yaml");
const Ajv = require("ajv");

function schemaPath() {
  try {
    const npmRoot = execSync("npm root -g", { encoding: "utf8" }).trim();
    const candidate = path.join(npmRoot, "@forge/cli/node_modules/@forge/manifest/out/schema/manifest-schema.json");
    return fs.existsSync(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

const file = path.join(__dirname, "..", "manifest.yml");
const manifest = YAML.parse(fs.readFileSync(file, "utf8"));
const schema = schemaPath();
if (!schema) {
  console.log("manifest: parsed ok (Forge CLI not installed, schema check skipped)");
  process.exit(0);
}
const ajv = new Ajv({ allErrors: true, strict: false });
const validate = ajv.compile(JSON.parse(fs.readFileSync(schema, "utf8")));
if (!validate(manifest)) {
  for (const error of validate.errors ?? []) {
    console.error(`error: ${error.instancePath || "/"} ${error.message}`);
  }
  process.exit(1);
}
console.log(`manifest: valid against the Forge schema (${Object.keys(manifest.modules).length} module types)`);
