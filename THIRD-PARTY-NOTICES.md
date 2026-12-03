# Third-party notices

ShipCheck's own code is MIT (see `LICENSE`). The committed Custom UI bundle in
`static/app/app.js` is built from `ui/src` and includes third-party code
bundled into it:

| Package | Version | Licence | Used for |
| --- | --- | --- | --- |
| [`@forge/bridge`](https://www.npmjs.com/package/@forge/bridge) | as resolved in `package-lock.json` | Atlassian Developer Terms | the page's calls to the resolver |
| [`@iframe-resizer/core`](https://www.npmjs.com/package/@iframe-resizer) (via `@forge/bridge`) | 4.4.x | MIT | resizing the iframe inside Jira |

Development-only dependencies (not shipped in the bundle): `esbuild` (MIT),
`playwright` (Apache-2.0), `ajv` (MIT), `yaml` (ISC), and Atlassian's
`@forge/cli`, `@forge/resolver` and `@forge/api` packages.

No third-party application code was copied into `src/` or `ui/`.
