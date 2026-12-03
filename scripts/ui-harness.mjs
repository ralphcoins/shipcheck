import http from "node:http";
import { readFile, mkdir, cp } from "node:fs/promises";
import { dirname, resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const outDir = resolve(root, ".harness");
export const PORT = Number(process.env.HARNESS_PORT ?? 4310);

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };

export async function buildHarness() {
  await mkdir(outDir, { recursive: true });
  await build({
    entryPoints: [resolve(root, "ui/src/main.js")],
    bundle: true,
    format: "iife",
    target: "es2020",
    outfile: resolve(outDir, "app.js"),
    logLevel: "warning",
    plugins: [
      {
        name: "mock-bridge",
        setup(b) {
          b.onResolve({ filter: /^@forge\/bridge$/ }, () => ({ path: resolve(root, "scripts/mock-bridge.js") }));
          b.onResolve({ filter: /^node:crypto$/ }, () => ({ path: resolve(root, "scripts/crypto-shim.cjs") }));
        },
      },
    ],
  });
  await cp(resolve(root, "ui/index.html"), resolve(outDir, "index.html"));
  await cp(resolve(root, "ui/src/styles.css"), resolve(outDir, "styles.css"));
}

export function serve() {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    const name = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    try {
      const body = await readFile(resolve(outDir, name));
      res.writeHead(200, { "content-type": TYPES[extname(name)] ?? "application/octet-stream" });
      res.end(body);
    } catch {
      if (name === "live.json") {
        res.writeHead(200, { "content-type": "application/json" }).end("null");
        return;
      }
      res.writeHead(404).end("not found");
    }
  });
  return new Promise((resolvePromise) => server.listen(PORT, "127.0.0.1", () => resolvePromise(server)));
}

