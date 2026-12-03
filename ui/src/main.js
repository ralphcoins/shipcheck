import { invoke, view } from "@forge/bridge";

const root = document.getElementById("app");

const state = {
  projectKey: null,
  versions: [],
  spaces: [],
  siteUrl: "",
  versionId: null,
  spaceId: null,
  run: null,
  loading: true,
  error: null,
  busy: null,
  notice: null,
};

const ICON = {
  pass: '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  warn: '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path d="M8 2.5l6 10.5H2z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8 6.5v3.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="8" cy="11.6" r="0.9" fill="currentColor"/></svg>',
  fail: '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  not_verified: '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M6.2 6.2a1.9 1.9 0 113.1 1.5c-.7.5-1.3 1-1.3 1.9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="11.8" r="0.9" fill="currentColor"/></svg>',
};
const STATUS_ICON = ICON;
const STATUS_WORD = { pass: "Passed", warn: "Warning", fail: "Failed", not_verified: "Not verified" };

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function utc(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return esc(iso);
  return `${date.toISOString().slice(0, 10)} ${date.toISOString().slice(11, 16)} UTC`;
}

function versionSort(a, b) {
  return (a.releaseDate ?? "9999-12-31").localeCompare(b.releaseDate ?? "9999-12-31") || a.name.localeCompare(b.name);
}

function currentVersion() {
  return state.versions.find((v) => String(v.id) === String(state.versionId)) ?? null;
}

function issueHref(key) {
  return state.siteUrl ? `${state.siteUrl}/browse/${encodeURIComponent(key)}` : "#";
}

function digestShort(digest) {
  return digest ? `${digest.slice(0, 12)}…` : "";
}

function renderToolbar() {
  const options = state.versions
    .slice()
    .sort(versionSort)
    .map(
      (v) =>
        `<option value="${esc(v.id)}" ${String(v.id) === String(state.versionId) ? "selected" : ""}>${esc(v.name)}${
          v.released ? " (released)" : v.releaseDate ? ` — due ${esc(v.releaseDate)}` : ""
        }</option>`,
    )
    .join("");
  return `<div class="brand"><div class="brand-mark">${ICON.pass}</div><div><div class="brand-name">ShipCheck</div></div></div>
<p class="brand-sub">Release gates for ${esc(state.projectKey ?? "this project")}, with the evidence behind every verdict.</p>
<div class="toolbar">
  <div class="field">
    <label for="version">Version</label>
    <select id="version" ${state.versions.length === 0 ? "disabled" : ""}>${options || '<option value="">No versions</option>'}</select>
  </div>
  <button class="btn btn-primary" id="run" ${state.loading || !state.versionId ? "disabled" : ""}>
    ${state.loading ? "Checking…" : "Run check"}
  </button>
  <div class="spacer"></div>
  <div class="meta">
    ${
      state.run
        ? `Checked ${utc(state.run.checkedAt)} · digest <code title="${esc(state.run.digest)}">${esc(digestShort(state.run.digest))}</code>`
        : "Six gates over the issues in this version."
    }
  </div>
</div>`;
}

function renderVerdict() {
  if (state.loading && !state.run) {
    return `<div class="verdict"><div class="verdict-top">
      <div style="flex:1"><div class="skeleton" style="width:40%;height:22px"></div><div class="skeleton" style="width:70%;margin-top:10px"></div></div>
    </div></div>`;
  }
  if (!state.run) return "";
  const { verdict } = state.run;
  const diff = state.run.diff;
  let changed = "";
  if (diff) {
    const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
    const bits = [];
    if (diff.resolved.length) bits.push(`${plural(diff.resolved.length, "gate")} resolved`);
    if (diff.regressed.length) bits.push(`${plural(diff.regressed.length, "gate")} newly failing`);
    const added = diff.stillFailing.reduce((n, g) => n + g.added.length, 0);
    const removed = diff.stillFailing.reduce((n, g) => n + g.removed.length, 0);
    if (added) bits.push(`${plural(added, "new issue")}`);
    if (removed) bits.push(`${plural(removed, "issue")} cleared`);
    const text = bits.length ? bits.join(" · ") : "no gate changed state";
    changed = `<div class="changed"><strong>Since the last check on this page${diff.since ? ` (${utc(diff.since)})` : ""}:</strong><span class="delta">${esc(text)}</span></div>`;
  }
  return `<div class="verdict ${esc(verdict.state)}">
  <div class="verdict-top">
    <div>
      <h1 class="verdict-state">${esc(verdict.label)}</h1>
      <p class="verdict-explain">${esc(verdict.explain)}</p>
    </div>
    <div class="verdict-counts">
      <div class="count"><b>${verdict.passed}</b><span>passed</span></div>
      <div class="count"><b>${verdict.failed}</b><span>failed</span></div>
      ${verdict.warned ? `<div class="count"><b>${verdict.warned}</b><span>warning${verdict.warned === 1 ? "" : "s"}</span></div>` : ""}
      <div class="count"><b>${verdict.unverified}</b><span>unverified</span></div>
    </div>
  </div>
  ${changed}
</div>`;
}

function evidenceList(gate) {
  if (!gate.evidence.length) return "";
  const items = gate.evidence
    .map((item) => {
      if (item.kind === "issue") {
        const rest = item.label?.startsWith(item.key)
          ? item.label.slice(item.key.length).replace(/^[\s·]+/, "")
          : (item.label ?? "");
        const reason = [rest, item.detail].filter(Boolean).join(" — ");
        return `<li><a href="${esc(issueHref(item.key))}" target="_blank" rel="noopener">${esc(item.key)}</a><span class="detail">${esc(reason)}</span></li>`;
      }
      return `<li>${esc(item.label)}${item.value ? `<span class="detail">${esc(item.value)}</span>` : ""}</li>`;
    })
    .join("");
  const more = gate.truncated ? `<div class="more">and ${gate.truncated} more, each in Jira</div>` : "";
  const total = gate.evidence.length + (gate.truncated ?? 0);
  return `<details class="gate-evidence"><summary>Evidence (${total})</summary><ul class="evidence-list">${items}</ul>${more}</details>`;
}

function renderGates() {
  if (!state.run) return "";
  const rows = state.run.gates
    .map(
      (gate) => `<div class="gate ${esc(gate.status)}">
  <div class="gate-status" aria-hidden="true">${STATUS_ICON[gate.status] ?? "?"}</div>
  <div>
    <div class="gate-title">${esc(gate.title)} <span class="gate-summary">— ${esc(gate.summary)}</span></div>
    <div class="gate-question">${esc(gate.question)}</div>
    ${evidenceList(gate)}
  </div>
  <div class="gate-tag" title="${esc(gate.severity)} severity">${esc(STATUS_WORD[gate.status] ?? gate.status)}</div>
</div>`,
    )
    .join("");
  return `<div class="section-head"><h2>Gates</h2><p>Each result comes from the fields and links read in this run.</p></div>
<div class="gates">${rows}</div>`;
}

function renderActions() {
  if (!state.run) return "";
  const failing = state.run.gates.filter((g) => g.status === "fail").length;
  const spaceOptions = state.spaces
    .map((s) => `<option value="${esc(s.id)}|${esc(s.key)}" ${String(s.id) === String(state.spaceId) ? "selected" : ""}>${esc(s.name)}</option>`)
    .join("");
  const notice = state.notice
    ? `<div class="notice ${state.notice.error ? "error" : ""}">${state.notice.html ?? esc(state.notice.text)}</div>`
    : "";
  return `<div class="actions">
  <button class="btn btn-secondary" id="record" ${state.busy ? "disabled" : ""}>${
    state.busy === "writeRecord" ? "Writing…" : "Write decision record to Confluence"
  }</button>
  ${
    state.spaces.length > 1
      ? `<div class="field" style="min-width:150px"><label for="space">Space</label><select id="space">${spaceOptions}</select></div>`
      : ""
  }
  <button class="btn btn-secondary" id="file" ${state.busy || failing === 0 ? "disabled" : ""}>${
    state.busy === "fileBlockers" ? "Filing…" : "File blockers in Jira"
  }</button>
  <span class="hint">${
    failing === 0
      ? "Nothing to file: no gate failed."
      : state.run.saved?.followupKey
        ? `A follow-up issue is already filed: ${esc(state.run.saved.followupKey)}.`
        : `Files one Jira issue naming ${state.run.version?.name ?? "this version"} and listing the failing gates.`
  }</span>
  ${notice}
</div>`;
}

function renderFoot() {
  if (!state.run) return "";
  const count = state.run.gates ? state.run.issues ?? null : null;
  const thresholds = `stale work ${state.run.policy.staleDays} days · critical ${state.run.policy.criticalPriorities.join(" / ")}`;
  return `<div class="foot">
  <span>Read ${state.run.issueCount ?? "—"} issue${state.run.issueCount === 1 ? "" : "s"} and 1 version from Jira</span>
  <span>Thresholds: ${esc(thresholds)}</span>
  <span>Data digest <code>${esc(digestShort(state.run.digest))}</code></span>
  <span>Agent: ask Rovo “is ${esc(state.projectKey)} ${esc(currentVersion()?.name ?? "")} ready to ship?”</span>
</div>`;
}

function renderEmpty() {
  return `<div class="empty"><h2>No versions in ${esc(state.projectKey)}</h2>
  <p>ShipCheck checks a release. Create a version in Jira (Project settings → Releases), come back, and the page will list it.</p></div>`;
}

function render() {
  const body = [];
  body.push(`<div class="wrap">`);
  body.push(renderToolbar());
  if (state.error) body.push(`<div class="notice error">${esc(state.error)} <button class="btn btn-secondary" id="retry" style="margin-left:10px">Try again</button></div>`);
  if (!state.versions.length && !state.loading) body.push(renderEmpty());
  body.push(renderVerdict());
  body.push(renderGates());
  body.push(renderActions());
  body.push(renderFoot());
  body.push(`</div>`);
  root.innerHTML = body.join("");
  wire();
}

function wire() {
  const version = document.getElementById("version");
  if (version) {
    version.onchange = async () => {
      state.versionId = version.value;
      state.run = null;
      state.notice = null;
      render();
      await runCheck();
    };
  }
  const space = document.getElementById("space");
  if (space) space.onchange = () => (state.spaceId = space.value.split("|")[0]);
  const run = document.getElementById("run");
  if (run) run.onclick = () => runCheck();
  const record = document.getElementById("record");
  if (record) record.onclick = () => writeRecord();
  const file = document.getElementById("file");
  if (file) file.onclick = () => fileBlockers();
  const retry = document.getElementById("retry");
  if (retry) retry.onclick = () => init();
}

async function runCheck() {
  if (!state.versionId) return;
  state.loading = true;
  state.error = null;
  state.notice = null;
  render();
  try {
    const run = await invoke("runCheck", { projectKey: state.projectKey, versionId: state.versionId });
    state.run = run;
    state.issueCount = run.issueCount;
  } catch (error) {
    state.error = `The check could not run: ${error?.message ?? error}`;
    state.run = null;
  }
  state.loading = false;
  render();
}

async function writeRecord() {
  state.busy = "writeRecord";
  state.notice = null;
  render();
  try {
    const [spaceId, spaceKey] = (state.spaceId ?? "").split("|").length === 2 ? state.spaceId.split("|") : [undefined, undefined];
    const result = await invoke("writeRecord", { projectKey: state.projectKey, versionId: state.versionId, spaceId, spaceKey });
    state.notice = {
      html: `${result.created ? "Record created" : "Record updated"}: <a href="${esc(result.pageUrl)}" target="_blank" rel="noopener">${esc(result.title)}</a> (v${esc(result.version)}).`,
    };
  } catch (error) {
    state.notice = { error: true, text: `The record was not written: ${error?.message ?? error}` };
  }
  state.busy = null;
  render();
}

async function fileBlockers() {
  state.busy = "fileBlockers";
  state.notice = null;
  render();
  try {
    const result = await invoke("fileBlockers", { projectKey: state.projectKey, versionId: state.versionId });
    if (result.filed) {
      state.notice = { html: `Filed <a href="${esc(result.url)}" target="_blank" rel="noopener">${esc(result.key)}</a> in Jira with the failing gates.` };
      if (state.run) state.run.saved = { ...(state.run.saved ?? {}), followupKey: result.key };
    } else {
      state.notice = { text: result.reason ?? (result.alreadyFiled ? `Already filed: ${result.key}` : "Nothing to file.") };
    }
  } catch (error) {
    state.notice = { error: true, text: `The follow-up issue was not created: ${error?.message ?? error}` };
  }
  state.busy = null;
  render();
}

async function init() {
  state.loading = true;
  render();
  try {
    const context = await view.getContext();
    state.projectKey = context?.extension?.project?.key ?? context?.projectKey ?? null;
    if (!state.projectKey) throw new Error("Open ShipCheck from the project page of a Jira project.");
    const bootstrap = await invoke("bootstrap", { projectKey: state.projectKey });
    state.versions = bootstrap.versions ?? [];
    state.spaces = bootstrap.spaces ?? [];
    state.siteUrl = bootstrap.siteUrl ?? "";
    state.spaceId = state.spaces[0] ? `${state.spaces[0].id}|${state.spaces[0].key}` : null;
    const next = state.versions.filter((v) => !v.released && !v.archived).sort(versionSort)[0] ?? state.versions[0] ?? null;
    state.versionId = next?.id ?? null;
    state.loading = false;
    render();
    if (state.versionId) await runCheck();
  } catch (error) {
    state.error = error?.message ?? String(error);
    state.loading = false;
    render();
  }
}

init();
