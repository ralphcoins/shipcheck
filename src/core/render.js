/**
 * Render a run as a Confluence storage-format page: the human half of the
 * record. Plain XHTML only, so it survives Confluence's editor and can be read
 * back by anyone with the page.
 */

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const RESULT_LABEL = { pass: "Passed", warn: "Warning", fail: "Failed", not_verified: "Not verified" };

function issueLink(siteUrl, key) {
  const href = `${siteUrl}/browse/${encodeURIComponent(key)}`;
  return `<a href="${esc(href)}">${esc(key)}</a>`;
}

function diffBlock(diff) {
  if (!diff) return "";
  if (!diff.changed) {
    return `<h2>What changed since the last record</h2>
<p>No gate changed state since the record of ${esc((diff.since ?? "").slice(0, 16).replace("T", " "))} UTC.</p>`;
  }
  const lines = [];
  for (const gate of diff.resolved) lines.push(`<li>Resolved: ${esc(gate.title)}</li>`);
  for (const gate of diff.regressed) lines.push(`<li>Newly failing: ${esc(gate.title)}</li>`);
  for (const gate of diff.stillFailing) {
    const bits = [];
    if (gate.added.length) bits.push(`new: ${gate.added.map(esc).join(", ")}`);
    if (gate.removed.length) bits.push(`cleared: ${gate.removed.map(esc).join(", ")}`);
    if (bits.length) lines.push(`<li>Still failing: ${esc(gate.title)} (${bits.join("; ")})</li>`);
  }
  return `<h2>What changed since the last record</h2>
<p>Compared with the record of ${esc((diff.since ?? "").slice(0, 16).replace("T", " "))} UTC:</p>
<ul>${lines.join("")}</ul>`;
}

function gateRows(run) {
  return run.gates
    .map(
      (gate) => `<tr>
<td><strong>${esc(gate.title)}</strong><br/><span>${esc(gate.question)}</span></td>
<td>${esc(RESULT_LABEL[gate.status] ?? gate.status)}</td>
<td>${esc(gate.summary)}</td>
</tr>`,
    )
    .join("\n");
}

function evidenceBlocks(run) {
  const failing = run.gates.filter((g) => g.status !== "pass");
  if (failing.length === 0) return "<p>No gate failed, so there is no evidence list to read.</p>";
  return failing
    .map((gate) => {
      const items = gate.evidence
        .map((item) => {
          if (item.kind === "issue") {
            return `<li>${issueLink(run.siteUrl, item.key)} — ${esc(item.detail ?? item.label)}</li>`;
          }
          return `<li>${esc(item.label)}${item.value ? `: ${esc(item.value)}` : ""}</li>`;
        })
        .join("");
      const more = gate.truncated ? `<li>and ${gate.truncated} more, listed in the app</li>` : "";
      return `<h3>${esc(gate.title)} — ${esc(RESULT_LABEL[gate.status])}</h3>
<ul>${items}${more}</ul>`;
    })
    .join("\n");
}

function renderRecord(run) {
  const checked = (run.generatedAt ?? "").slice(0, 16).replace("T", " ");
  return `<p><strong>${esc(run.verdict.label)}.</strong> ${esc(run.verdict.explain)}</p>
<p><strong>Version:</strong> ${esc(run.version.projectKey)} ${esc(run.version.name)} &nbsp;·&nbsp; <strong>Checked:</strong> ${esc(checked)} UTC &nbsp;·&nbsp; <strong>Data digest:</strong> <code>${esc(run.digest)}</code></p>
${diffBlock(run.diff)}
<h2>The six gates</h2>
<table>
<tbody>
<tr><th>Gate</th><th>Result</th><th>What the data said</th></tr>
${gateRows(run)}
</tbody>
</table>
<h2>Evidence</h2>
${evidenceBlocks(run)}
<h2>What this record is</h2>
<p>This page was written by ShipCheck from a read of the Jira version at the time above. The digest is a SHA-256 over a normalised snapshot of the fields these gates read — version, status category, priority, assignee, dates, estimate and blocker keys, in a fixed order. Two records with the same digest were computed from the same data; a different digest means the data moved, not that the verdict did. Gates are computed by code, not by a model; thresholds are ${esc(`stale work ${run.policy.staleDays} days, critical priorities ${run.policy.criticalPriorities.join(" and ")}`)}. A gate whose data could not be read is marked <em>not verified</em> and never counted as a pass.</p>`;
}

module.exports = { renderRecord, esc };
