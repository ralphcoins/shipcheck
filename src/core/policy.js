/**
 * Thresholds for the release gates. Every number here is a policy choice, not
 * data: the report says so wherever one of them appears.
 */
const DEFAULT_POLICY = {
  staleDays: 7,
  criticalPriorities: ["Highest", "High"],
  blockerLinkPhrases: ["is blocked by"],
  blockerLinkTypes: ["Blocks"],
  bugTypes: ["Bug"],
  doneCategory: "Done",
  inProgressCategory: "In Progress",
  maxIssues: 2000,
  ignoreLabels: ["shipcheck"],
};

module.exports = { DEFAULT_POLICY };
