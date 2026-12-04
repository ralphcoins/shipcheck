# Devpost submission — field by field

The video link and the installation link are pasted into the form by the owner and are not kept in this repository. Everything else is final text.

## Project name

ShipCheck

## Elevator pitch (one line)

A release gate for Jira: it reads the version, tells you what is actually blocking the ship, and writes an auditable record of what the data said.

## Category

Apps for Software Teams

## Bonus prize

Best Agents — Rovo/Assignable agents

## Video demo

Public YouTube link (under five minutes, captions burned in, no voice)

## Repository

https://github.com/ralphcoins/shipcheck

## Try it out (installation link)

The installation link from the developer console (Distribution)

### Judge instructions (paste into "try it out" or the additional-info field)

**What the app needs:** a Jira Cloud site with Confluence on the same site (for the record), and Rovo enabled only if you want to try the agent. Jira Software must be present, because the page is a Jira project page. Nothing else: no keys, no configuration, no external service.

1. Open the installation link as a site admin and install on a Jira site. Jira asks for consent to the app's scopes on first load — allow it, or the page cannot read anything.
2. Open a Jira Software project that has at least one version (Project settings → Releases). ShipCheck appears in the project navigation and picks the next unreleased version.
3. The six gates run on first load. Expand **Evidence** on any gate to see the issues behind it.
4. **Write decision record to Confluence** creates `Release record: <PROJECT> <version>` in the space you pick: the verdict, the gate table, the issue links, the thresholds and a SHA-256 over a normalised snapshot of the fields the gates read.
5. **File blockers in Jira** creates one issue naming the version and listing the failing gates (once per version). It carries no fix version, so it never counts against the release it describes.
6. For the agent: open **Rovo → Agents**, choose **ShipCheck**, and ask *"Is <PROJECT> <version> ready to ship?"*, then *"What changed since the last check?"*. (The agent needs Rovo enabled on the site; the page does not.)
7. A project with no versions shows an empty state that explains the one step needed; the app never invents a release.

## How the project meets the main technology requirement

The rules ask for a project built on Atlassian's platform for this hackathon. ShipCheck is a Forge app, and every part of it runs on Atlassian infrastructure rather than beside it:

- **Runs on Forge.** `runtime: nodejs24.x`, four module types declared in `manifest.yml`: `jira:projectPage` (the Custom UI page, hosted by Jira), `function` (one resolver), `action` (four Rovo actions) and `rovo:agent`. No server of ours exists anywhere; there is no separate deployment, no container and no database.
- **Runs on Atlassian.** The deployed version is marked eligible for the *Runs on Atlassian* programme, so it executes on Atlassian-hosted compute.
- **Calls the products as the user.** Every Jira and Confluence request goes through `api.asUser()` with granular scopes (`read:jira-work`, `write:jira-work`, `read:space:confluence`, `read:page:confluence`, `write:page:confluence`, `storage:app`), so the app can only ever see and do what the person viewing it can.
- **Uses Forge storage** for the previous run and the record id, and **Forge Custom UI** with `@forge/bridge` for the page.

## Bonus prize write-up — Best Agents (Rovo/Assignable agents)

Eligibility comes from the modules the manifest declares: `rovo:agent` (`shipcheck-agent`) plus four `rovo:action` modules the agent calls as tools.

- **Why an agent and not a chat window.** The question "can we ship?" is asked in conversation, by a lead who will not open another dashboard. The agent answers it where the question is asked, and answers it with the same code path the page uses.
- **What the agent can do.** `check-release` (run the six gates over a version), `whats-changed` (compare against the previous check), `file-blockers` (file one Jira issue listing what failed) and `write-record` (write or update the Confluence decision record). Four actions, one service, no second implementation.
- **Why its answers are checkable.** The action returns the verdict, the gates, the counts, the issue keys, the check time and the data digest. The agent's prompt tells it to quote those and nothing else. A judge can run the same check on the page and compare — same numbers, same digest.
- **What it is instructed to do with missing data.** Its prompt tells it to say a gate is *not verified* rather than guess, and to report a failed action instead of inventing a verdict. That is an instruction like any other; what makes it hold is that the action marks the gate unverified itself and returns `ok:false` on a failure.

## Built with

Atlassian Forge (Node.js 24 runtime) · Jira Cloud REST API v3 · Confluence Cloud REST API v2 · Rovo agents (`rovo:agent`, `rovo:action`) · Forge Custom UI · `@forge/api`, `@forge/bridge`, `@forge/resolver` · Node's built-in test runner · Playwright (development only)

## About the project

### Inspiration

Every team I have watched ship has the same five minutes before a release: someone asks "are we good?", and the answer is assembled by hand from a spreadsheet, a saved JQL filter, a Slack thread and memory. The checklist apps collect what people *say*; none of them record what the *data* said at the moment of the decision.

That gap matters months later. After an incident, the question is not "did we have a checklist" but "what did we know when we said yes?". ShipCheck answers both from the work itself.

### What it does

Pick a version. ShipCheck runs six deterministic gates over the issues in it:

| Gate | Question | Severity |
| --- | --- | --- |
| Unresolved blockers | Is any issue still waiting on work that is not done? Cross-project links included. | high |
| Open high-priority bugs | Are High or Highest bugs still open in the version? | high |
| Work with no recent activity | Has in-progress work been untouched for more than 7 days? | medium |
| Unassigned work | Does every open issue have an owner? | medium |
| Estimates on open work | Is open work estimated, so the release date means something? | medium (warning) |
| Release date | Does the version carry a release date, and is it still ahead? | low |

The verdict is a count, not a score: **Not ready to ship** when a high gate fails, **Ship at your own risk** when a medium or low gate fails or anything could not be checked, **Ready to ship** when nothing failed. Every gate lists the issue keys, statuses and dates behind it and links to each issue. A gate whose data is missing says *not verified* — it is never counted as a pass. Estimates are a warning, not a failure, so a team that estimates in story points can still reach a green verdict.

Then it acts:

- **The decision record.** One click writes a Confluence page with the verdict, the gate table, the evidence links, the policy thresholds and a SHA-256 over a normalised snapshot of the fields the gates read. Running the check again updates the same page and shows what changed **since the previous record**: resolved, newly failing, new issues, cleared issues. Checklist apps record what people said; this records what the data said.
- **The follow-up issue.** One click files a Jira issue naming the version and listing the failing gates, labelled, and only once per version — without a fix version, so the issue stays out of the release it is measuring.
- **The agent.** The app ships a Rovo agent with four actions (check a release, what changed, file the blockers, write the record). The agent is instructed to state only what those actions returned, so its answer carries the same gate results, issue keys and digest as the page.

### How it is built

The core is pure functions over data — gates, verdict, digest diff, and the Confluence renderer — with no I/O, which is why 55 unit tests cover every gate and every failure path without an Atlassian account. The adapters that call Jira and Confluence sit behind those functions: cursor-paginated JQL search with a fallback to the legacy endpoint, version discovery, issue creation, and Confluence page create/update with a v1 fallback for older sites.

The page is a Forge Custom UI app rendered inside the Jira project page. The Rovo actions call the same service as the page, so the agent and the UI can never disagree.

**AI disclosure.** ShipCheck was built by Capy, an AI coding agent, under the direction of its human author, who set the scope, reviewed the result and submits it. Capy used several models during the build: DeepSeek V4.1 Flash, OpenAI GPT-6.1 Terra and Anthropic Claude Sonnet 5.5, and the package was reviewed by Claude models. The app's runtime behaviour is deterministic code: no model runs when a gate is evaluated, and the Rovo agent is instructed to quote only what its actions returned.

### Challenges

- **Forge's scope model moved.** The classic Confluence scopes are rejected now; `forge lint` pushed the manifest to the granular `read:space:confluence`, `read:page:confluence`, `write:page:confluence`. Worth knowing that a schema-valid manifest is not a semantically valid one.
- **Jira's issue search moved** to a cursor-paginated endpoint. The app uses it and falls back once if a site still answers only the old one.
- **Writes need a user.** Forge apps can run as the app or the user; the gates read as the user, so a gate can only report what the viewer is allowed to see, and the two write actions run with the viewer's own permissions.
- **Honest failure is design work.** It is easy to render "no blockers" when the blocker data failed to load. Making *not verified* a first-class state, with the reason and without a number, took more thought than any single gate.

### What I learned

An evidence trail is only worth something if the reader can tell the difference between "checked and clean" and "could not check". The digest and the thresholds on the record page are what let the next reader see whether the data moved and what "pass" meant, instead of looking at a screenshot of a green tick.

### What's next

An organisation-wide default record space, a scheduled check per release with the agent posting changes, and reading a team's release-notes page as a seventh gate (does the documentation mention every shipped issue?) rather than only writing to Confluence.
