/**
 * The verdict is a count of what failed, not a score. A score invites tuning;
 * a list of failing gates and unverified checks is a decision.
 */
function computeVerdict(gates) {
  const failed = gates.filter((g) => g.status === "fail");
  const failedHigh = failed.filter((g) => g.severity === "high");
  const unverified = gates.filter((g) => g.status === "not_verified");
  const warned = gates.filter((g) => g.status === "warn");
  const passed = gates.filter((g) => g.status === "pass");

  let state = "ready";
  if (failedHigh.length > 0) state = "blocked";
  else if (failed.length > 0 || unverified.length > 0) state = "at_risk";

  const labels = { blocked: "Not ready to ship", at_risk: "Ship at your own risk", ready: "Ready to ship" };

  let explain;
  if (state === "blocked") {
    explain = `${failedHigh.length} release-blocking gate${failedHigh.length === 1 ? "" : "s"} failed: ${failedHigh.map((g) => g.title).join(", ")}.`;
  } else if (state === "at_risk") {
    const parts = [];
    if (failed.length) parts.push(`${failed.length} gate${failed.length === 1 ? "" : "s"} failed (${failed.map((g) => g.title).join(", ")})`);
    if (unverified.length) parts.push(`${unverified.length} could not be checked`);
    explain = `${parts.join("; ")}. Nothing blocking, but the release is not clean.`;
  } else if (warned.length) {
    explain = `No gate failed. ${warned.length} gate${warned.length === 1 ? " carries" : "s carry"} a warning: ${warned.map((g) => g.title).join(", ")}.`;
  } else {
    explain = "All six gates passed on the data read for this run.";
  }

  return {
    state,
    label: labels[state],
    explain,
    passed: passed.length,
    failed: failed.length,
    failedHigh: failedHigh.length,
    unverified: unverified.length,
    warned: warned.length,
    total: gates.length,
  };
}

module.exports = { computeVerdict };
