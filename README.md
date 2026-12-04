# ShipCheck

**A release gate for Jira that leaves evidence.** Pick a version; ShipCheck reads its issues, runs six deterministic gates, tells you what is actually blocking the release, and writes a decision record to Confluence that a reader can audit months later.

Built for Codegeist 2026 on Atlassian Forge, in the *Apps for Software Teams* category and the *Best Agents — Rovo/Assignable agents* bonus prize.

## The problem

Before a release, a team lead asks three questions: can we ship, what is blocking us, and what did we know when we decided? The answers usually live in a spreadsheet, a Slack thread, and someone's memory. Checklist apps collect what people type; none of them record what the data said at the moment of the decision.

ShipCheck answers from the work itself and keeps the receipt.

## What it does

Six gates, each computed from Jira fields and links, each with its evidence:

| Gate | Question | Severity |
| --- | --- | --- |
| Unresolved blockers | Is any issue still waiting on work that is not done? (cross-project links included) | high |
| Open high-priority bugs | Are High or Highest bugs still open in this version? | high |
| Work with no recent activity | Has in-progress work been untouched for more than 7 days? | medium |
| Unassigned work | Does every open issue have an owner? | medium |
| Estimates on open work | Is open work estimated, so the release date means something? | medium (warning) |
| Release date | Does the version carry a release date, and is it still ahead? | low |

The verdict is a count, not a score: **Not ready to ship** if a high gate fails, **Ship at your own risk** if a medium or low gate fails or anything could not be checked, **Ready to ship** when nothing failed — warnings do not block a ship. Every gate lists the issue keys, statuses and dates behind it, links straight to each issue, and says *not verified* — never "pass" — when the data it needs is missing. Estimates are a warning rather than a failure, because a team that estimates in story points is still shippable; a version too big to read in one pass reports every gate as not verified rather than guessing.

Three things beyond the checklist:

- **A decision record in Confluence.** One click writes the verdict, the gate table, the evidence links, the policy thresholds and a SHA-256 over a normalised snapshot of the fields the gates read. Writing it again updates the same page and shows what changed since the previous *record*, not since the previous page view.
- **A follow-up issue in Jira.** One click files a single issue with the failing gates, naming the version in its summary and body, labelled `shipcheck`. It deliberately carries no fix version, so the issue does not join the release it is measuring. Idempotent: it will not file twice.
- **A Rovo agent.** "Is PROJ 2.4 ready to ship?" runs the same check and answers with the same gate results. Actions: check a release, what changed since the last check, file the blockers, write the record.

## How Jira is used

- `GET /rest/api/3/project/{key}/versions` — the release and its dates.
- `POST /rest/api/3/search/jql` — the issues in the version, paged by cursor, with fields: status, status category, priority, assignee, updated, time estimate, issue type and issue links. Sites that no longer answer the cursor endpoint fall back once to `/rest/api/3/search`.
- `GET /rest/api/3/serverInfo` — the site URL used for the issue links in the record.
- `POST /rest/api/3/issue` — the follow-up issue, written as Atlassian Document Format.
- All reads and writes go through `asUser()`, so a gate can only report what the person looking at it can see, and the first load asks for consent once.

## How Confluence is used

- `GET /wiki/api/v2/spaces` — the spaces the record can be written to.
- `GET /wiki/api/v2/pages` (v1 content API fallback) — the existing record for this version, so a re-run updates the same page rather than creating a second one.
- `POST /wiki/api/v2/pages` and `PUT /wiki/api/v2/pages/{id}` — create or update the record, in Confluence storage format.

## How Rovo is used

The app declares a `rovo:agent` with four `action` modules that call the same service as the page. The agent's prompt *instructs* it to quote only what the actions returned, and the actions return gate results, counts and issue keys — no prose for it to embellish. A prompt is an instruction, not an enforcement mechanism: what keeps the numbers honest is that the actions carry them, not that the model is forbidden to add any.

**Captured on 2026-12-04.** The demo video shows the agent running in Ask Rovo on the demo site, scoped to the ShipCheck page. Asked "Is SHIP 2.4 ready to ship?", it answered with the action's gates, issue keys, check time and data digest. The page showed the same digest prefix. This is the answer as it appears in the capture, shortened:

```
You: Is SHIP 2.4 ready to ship?
ShipCheck: Not ready to ship: 2 release-blocking gates failed.
Failing Gates:
- Unresolved blockers (High): 1 blocking link. Evidence: SHIP-4 is blocked by PLAT-33510.
- Open high-priority bugs (High): 1 open bug. Evidence: SHIP-2.
- Unassigned work (Medium): 2 open issues have no assignee. Evidence: SHIP-2, SHIP-5.
Passed: Work with no recent activity; Release date (scheduled for 2026-12-20).
Check Time: 2026-12-04T07:32:18Z   Digest: 52ffe26317ab…
```

## Setup

Requirements: Node 22 or newer, a free Atlassian account with a Cloud developer site, and the Forge CLI.

```bash
npm install -g @forge/cli
export FORGE_EMAIL="you@example.com"        # or run: forge login
export FORGE_API_TOKEN="…"                  # id.atlassian.com → Security → API tokens
forge --version

git clone https://github.com/ralphcoins/shipcheck.git shipcheck
cd shipcheck
npm install
npm test                                    # 55 tests, no Atlassian account needed
npm run check                               # tests, manifest schema, and a stale-bundle check
npm run check:manifest                      # validates manifest.yml against the Forge schema
npm run check:bundle                        # fails if static/app is older than ui/
npm run build:ui                            # bundles the Custom UI page into static/app

# the manifest carries the app id of the published app, which belongs to its
# author. To run your own copy, replace app.id with a fresh UUID (any v4 value
# works), then register it under your own developer account.
forge register
forge deploy
forge install --site <your-site>.atlassian.net --product Jira
```

Then open any Jira Software project → **ShipCheck** in the project navigation.

### For judges

1. Install from the installation link on the submission page (site admin required).
2. Open a Jira Software project that has at least one version (Project settings → Releases). ShipCheck picks the next unreleased version by default.
3. The page runs the six gates on first load. Expand **Evidence** on any failing gate to see the issues behind it.
4. **Write decision record to Confluence** creates the page `Release record: <PROJECT> <version>` in the space you pick. **File blockers in Jira** creates the follow-up issue.
5. To watch the agent: open **Rovo → Agents**, pick **ShipCheck**, and ask *"Is <PROJECT> <version> ready to ship?"*. The agent needs Rovo enabled on the site; the project page does not.

A project without versions shows an empty state with the one step needed to create one — the app does not invent a release.

## Configuration

There is nothing to configure to use the app. Thresholds live in `src/core/policy.js` (stale work 7 days; critical priorities Highest and High) and are printed on the record page so a reader knows what "pass" meant.

Scopes requested: `read:jira-work`, `write:jira-work`, `read:jira-user` (Jira), `read:space:confluence`, `read:page:confluence`, `write:page:confluence` (Confluence), and `storage:app` for the run history. `forge lint` flags the classic Confluence scopes as invalid, so the app uses the granular ones.

## Limits, honestly

- **It reads a version, not a codebase.** ShipCheck knows what Jira and Confluence know. A blocker that nobody linked is invisible to it.
- **Estimates depend on Jira time tracking.** A project that does not use it gets *not verified*, not a pass.
- **The Rovo agent needs Rovo on the site.** The project page works without it. On a site where the app is installed on both Jira and Confluence, Rovo's agent browser listed two entries named ShipCheck; the manifest declares one `rovo:agent`, and one entry per product install is the likely cause (not verified).
- **The record is written in the space the user picks.** There is no organisation-wide default yet.
- **Two write actions, both explicit.** Filing the follow-up issue and writing the record only happen when the user clicks, or asks the agent to.

## Development

```bash
npm test                 # unit tests: gates, verdict, digest, render, adapters, service
npm run harness          # renders the page in headless Chromium with a mocked Forge bridge,
                         # writes screenshots to .harness/ and fails on console errors
npm run check:manifest   # schema check of manifest.yml
npm run build:ui         # rebuild static/app after editing ui/
```

The pure core (`src/core/`) has no I/O: gates, verdict, digest and the Confluence renderer are functions over data, which is why the tests can cover every gate and every failure path without an Atlassian account.

## Built with AI

ShipCheck was written for Codegeist 2026 by Capy, an AI coding agent, under the direction of its human author, who set the scope, reviewed the result and submits it. Capy used several models during the build: DeepSeek V4.1 Flash, OpenAI GPT-6.1 Terra and Anthropic Claude Sonnet 5.5, and the package was reviewed by Claude models. The app's runtime behaviour is deterministic code: no model runs when a gate is evaluated.

## Licence

MIT. See `LICENSE`.
