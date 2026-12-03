/**
 * Confluence's `_links.webui` is a path relative to the wiki root, so joining it
 * with the site root (or with URL()) drops the `/wiki` prefix and 404s. Join it
 * onto the wiki root the response named, or onto `<site>/wiki` when it named
 * none.
 */
function recordUrl({ siteUrl, base, webui, pageId }) {
  if (!webui) return `${siteUrl}/wiki/pages/${pageId}`;
  const root = (base ?? `${siteUrl}/wiki`).replace(/\/+$/, "");
  const path = webui.startsWith("/") ? webui : `/${webui}`;
  return `${root}${path}`;
}

module.exports = { recordUrl };
