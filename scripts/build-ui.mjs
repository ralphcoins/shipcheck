import { build } from "esbuild";
import { cp, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

async function bundle(outfile, alias) {
  await build({
    entryPoints: [resolve(root, "ui/src/main.js")],
    bundle: true,
    format: "iife",
    target: "es2020",
    outfile,
    minify: false,
    logLevel: "warning",
    plugins: alias
      ? [
          {
            name: "alias-forge-bridge",
            setup(b) {
              b.onResolve({ filter: /^@forge\/bridge$/ }, () => ({ path: alias }));
            },
          },
        ]
      : [],
  });
}

export async function buildUi(outDir = resolve(root, "static/app")) {
  await mkdir(outDir, { recursive: true });
  await bundle(resolve(outDir, "app.js"), null);
  await cp(resolve(root, "ui/index.html"), resolve(outDir, "index.html"));
  await cp(resolve(root, "ui/src/styles.css"), resolve(outDir, "styles.css"));
  return outDir;
}

if (process.argv[1] && process.argv[1].endsWith("build-ui.mjs")) {
  const flag = process.argv.indexOf("--out");
  const out = await buildUi(flag === -1 ? undefined : resolve(process.cwd(), process.argv[flag + 1]));
  console.log(`built ${out}`);
}
