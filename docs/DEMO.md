# Demo recording plan

Rules for this video: under five minutes, uploaded to YouTube and public, footage of the project working, no voice from the owner, **burned-in captions throughout** (the Mistake from MintCheck: a silent screen recording that the package called "captioned").

Target: **2:45**, 1280×720, H.264, under 40 MB, no audio track. Every caption is written below, so the recording session is a checklist rather than a performance.

Preconditions on the dev site: project `SHIP` with version `2.4`, eight issues in the shape of `test/fixtures/version-2.4.json` (PROJ → SHIP), a Confluence space `ENG`, Rovo Chat enabled.

| Time | Screen | Caption (burned in) |
| --- | --- | --- |
| 0:00 | Title card | **ShipCheck — a release gate for Jira that leaves evidence.** |
| 0:04 | Title card | Codegeist 2026 · Apps for Software Teams · Best Agents bonus |
| 0:08 | Jira project, version 2.4 selected | Release day: is 2.4 ready, what is blocking it, and what did we know when we said yes? |
| 0:16 | ShipCheck project page, first load | Open ShipCheck on the project. It reads the version and its issues, and runs six gates. |
| 0:24 | Verdict banner | **Not ready to ship.** The verdict is a count, not a score: two release-blocking gates failed. |
| 0:32 | Gate list | Six gates over the data Jira already has: blockers, critical bugs, stale work, ownership, estimates, release date. |
| 0:42 | Blockers gate expanded | Every gate carries its evidence. SHIP-4 is blocked by PLAT-33510, which is still In Progress. |
| 0:52 | Critical bugs gate expanded | A Highest-priority bug is open in the version: SHIP-2. |
| 1:00 | Unassigned gate | Two open issues have no owner. The count comes from the fields, not from a model. |
| 1:08 | Space picker and "Write decision record to Confluence" | Pick the Engineering Support space, then one click writes the decision record to Confluence. |
| 1:16 | Confluence record page | The record: the verdict, every gate, the issue links, the thresholds — and a SHA-256 over the normalised data the verdict was computed from. |
| 1:30 | Record page, scrolled to bottom | "What this record is" — so a reader in six months knows what "pass" meant and whether the data moved. |
| 1:40 | Jira: close SHIP-2 | Fix one thing: SHIP-2 is done. |
| 1:46 | Back to ShipCheck, Run check | Run the same check again. |
| 1:52 | Changed strip | **Since the last check on this page: 1 gate resolved.** The diff is computed from the stored run, not remembered. |
| 2:00 | Record page updated | The same Confluence page was updated, not duplicated, and now shows what changed. |
| 2:10 | Rovo Chat | Ask the same question in Rovo: *Is SHIP 2.4 ready to ship?* |
| 2:18 | Agent answer | The agent calls the same action and answers with the same gates, counts and issue keys. It is instructed to quote only what the action returned; the numbers come from the action, not the model. |
| 2:30 | Agent: what changed? | *What changed since the last check?* — the agent reads the diff action, not the page. |
| 2:38 | Title card | Install link in the submission. Six gates, one record, no invented numbers. |
| 2:44 | Title card | MIT licensed · built with AI under human direction |

Recording method: Playwright script (`scripts/record.mjs`, to be written once the site exists) driving Chromium, with each caption drawn as an overlay element before the screenshot for that step; frames assembled with ffmpeg at 5 fps and captions burned into the frames rather than a subtitle track, so they survive any player.

Rules to honour while recording: no third-party trademarks or music; the Atlassian UI is the product environment, which the rules require; no personal data of the owner in frame (use the demo account's display name only).
