#!/usr/bin/env node
/**
 * Load a browser session for the scripts that need a signed-in site.
 *
 * Two sources, in order:
 *   1. ../../.auth/state.json written by scripts/login.mjs
 *   2. ATLASSIAN_SESSION_TOKEN in the environment: the value of the
 *      cloud.session.token cookie from a signed-in browser, which is turned
 *      into a storage state here.
 */
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const authDir = resolve(root, "../../.auth");
export const statePath = resolve(authDir, "state.json");

export async function loadState(site) {
  const saved = JSON.parse(await readFile(statePath, "utf8").catch(() => "null"));
  if (saved) return { state: saved, source: "saved login" };

  const token = (process.env.ATLASSIAN_SESSION_TOKEN ?? "").trim();
  if (!token) return { state: null, source: "none" };

  const host = site.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const domain = host.split(".").slice(-2).join(".");
  return {
    source: "session cookie",
    state: {
      cookies: [
        {
          name: "cloud.session.token",
          value: token,
          domain: `.${domain}`,
          path: "/",
          expires: -1,
          httpOnly: true,
          secure: true,
          sameSite: "Lax",
        },
      ],
      origins: [],
    },
  };
}
