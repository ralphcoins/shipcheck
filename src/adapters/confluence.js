const { asUser, route } = require("@forge/api");

async function readJson(response, label) {
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${label} failed: HTTP ${response.status}${text ? ` — ${text.slice(0, 300)}` : ""}`);
  }
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label} returned a body that is not JSON (HTTP ${response.status})`);
  }
}

async function listSpaces() {
  const spaces = [];
  let cursor = null;
  do {
    const response = await asUser().requestConfluence(
      route`/wiki/api/v2/spaces?limit=250&type=global&sort=name${cursor ? `&cursor=${cursor}` : ""}`,
    );
    const data = await readJson(response, "Reading Confluence spaces");
    spaces.push(...(data.results ?? []));
    cursor = data._links?.next ? new URL(data._links.next, "https://example.invalid").searchParams.get("cursor") : null;
  } while (cursor);
  return spaces.map((space) => ({ id: space.id, key: space.key, name: space.name }));
}

/**
 * The v2 pages API is the current one; older sites answer only the v1 content
 * API, so a 404 on v2 falls back to v1 for reads.
 */
async function findPageByTitle(spaceId, spaceKey, title) {
  const v2 = await asUser().requestConfluence(
    route`/wiki/api/v2/pages?title=${title}&space-id=${spaceId}&limit=5&body-format=storage`,
  );
  if (v2.ok) {
    const data = await readJson(v2, "Looking up the record page");
    const page = (data.results ?? []).find((p) => p.title === title);
    if (!page) return null;
    return { id: page.id, title: page.title, version: page.version?.number ?? 1 };
  }
  if (v2.status !== 404) await readJson(v2, "Looking up the record page");
  const v1 = await asUser().requestConfluence(
    route`/wiki/rest/api/content?spaceKey=${spaceKey}&title=${title}&expand=version`,
  );
  const data = await readJson(v1, "Looking up the record page (v1)");
  const page = (data.results ?? [])[0];
  return page ? { id: page.id, title: page.title, version: page.version?.number ?? 1 } : null;
}

async function createPage({ spaceId, spaceKey, title, storageValue }) {
  const v2 = await asUser().requestConfluence(route`/wiki/api/v2/pages`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      spaceId,
      status: "current",
      title,
      body: { representation: "storage", value: storageValue },
    }),
  });
  if (v2.ok) {
    const data = await readJson(v2, "Creating the record page");
    return { id: data.id, version: data.version?.number ?? 1, webui: data._links?.webui ?? null, base: data._links?.base ?? null, via: "v2" };
  }
  if (v2.status !== 404 && v2.status !== 400) await readJson(v2, "Creating the record page");
  const v1 = await asUser().requestConfluence(route`/wiki/rest/api/content`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      type: "page",
      title,
      space: { key: spaceKey },
      body: { storage: { value: storageValue, representation: "storage" } },
    }),
  });
  const data = await readJson(v1, "Creating the record page (v1)");
  return { id: data.id, version: data.version?.number ?? 1, webui: data._links?.webui ?? null, base: data._links?.base ?? null, via: "v1" };
}

async function updatePage({ pageId, title, nextVersion, storageValue }) {
  const v2 = await asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}`, {
    method: "PUT",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      id: pageId,
      status: "current",
      title,
      body: { representation: "storage", value: storageValue },
      version: { number: nextVersion, message: "ShipCheck record update" },
    }),
  });
  if (v2.ok) {
    const data = await readJson(v2, "Updating the record page");
    return { id: pageId, version: nextVersion, webui: data._links?.webui ?? null, base: data._links?.base ?? null, via: "v2" };
  }
  if (v2.status !== 404 && v2.status !== 400) await readJson(v2, "Updating the record page");
  const v1 = await asUser().requestConfluence(route`/wiki/rest/api/content/${pageId}`, {
    method: "PUT",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      id: pageId,
      type: "page",
      title,
      body: { storage: { value: storageValue, representation: "storage" } },
      version: { number: nextVersion, message: "ShipCheck record update" },
    }),
  });
  const data = await readJson(v1, "Updating the record page (v1)");
  return { id: pageId, version: data.version?.number ?? nextVersion, webui: data._links?.webui ?? null, base: data._links?.base ?? null, via: "v1" };
}

function recordTitle(projectKey, versionName) {
  return `Release record: ${projectKey} ${versionName}`;
}

module.exports = { listSpaces, findPageByTitle, createPage, updatePage, recordTitle };
