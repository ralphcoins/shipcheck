// Browser-safe stand-in used only by the offline UI harness so the mock can
// reuse the real digest code path. Never shipped to Forge.
function createHash() {
  const chunks = [];
  return {
    update(chunk) {
      chunks.push(String(chunk));
      return this;
    },
    digest() {
      let acc = 7;
      for (const ch of chunks.join("")) acc = (acc * 31 + ch.charCodeAt(0)) % 2147483647;
      return acc.toString(16).padStart(8, "0").repeat(8);
    },
  };
}
module.exports = { createHash };
