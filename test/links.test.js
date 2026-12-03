const test = require("node:test");
const assert = require("node:assert/strict");
const { recordUrl } = require("../src/core/links.js");

const SITE = "https://example.atlassian.net";

test("the webui link is placed under the wiki root", () => {
  const url = recordUrl({ siteUrl: SITE, webui: "/spaces/ENG/pages/123/Release+record", pageId: "123" });
  assert.equal(url, `${SITE}/wiki/spaces/ENG/pages/123/Release+record`);
});

test("the API's own base wins when it sends one", () => {
  const url = recordUrl({ siteUrl: SITE, base: `${SITE}/wiki`, webui: "/spaces/ENG/pages/123/X", pageId: "123" });
  assert.equal(url, `${SITE}/wiki/spaces/ENG/pages/123/X`);
});

test("without a webui the page id is still reachable", () => {
  assert.equal(recordUrl({ siteUrl: SITE, pageId: "123" }), `${SITE}/wiki/pages/123`);
});
