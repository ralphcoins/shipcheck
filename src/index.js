const Resolver = require("@forge/resolver").default;
const service = require("./service");

const resolver = new Resolver();

function projectKeyFrom(req) {
  const fromPayload = req?.payload?.projectKey;
  const fromContext = req?.context?.extension?.project?.key;
  const projectKey = (fromPayload ?? fromContext ?? "").trim().toUpperCase();
  if (!projectKey) throw new Error("No project key: open the page from a Jira project.");
  return projectKey;
}

resolver.define("bootstrap", async (req) => {
  const projectKey = projectKeyFrom(req);
  const versions = await service.resolveVersionList(projectKey).catch((error) => {
    throw new Error(`Could not read the versions of ${projectKey}: ${error.message}`);
  });
  const spaces = await service.spaces().catch(() => []);
  const site = await service.site().catch(() => ({ baseUrl: "" }));
  return { projectKey, versions, spaces, siteUrl: site.baseUrl };
});

resolver.define("runCheck", async (req) => {
  const projectKey = projectKeyFrom(req);
  const versionId = String(req.payload?.versionId ?? "");
  if (!versionId) throw new Error("Pick a version first.");
  const run = await service.checkVersion(projectKey, versionId);
  return service.viewModel(run);
});

resolver.define("writeRecord", async (req) => {
  const projectKey = projectKeyFrom(req);
  const versionId = String(req.payload?.versionId ?? "");
  const spaceId = req.payload?.spaceId ? String(req.payload.spaceId) : undefined;
  const spaceKey = req.payload?.spaceKey ? String(req.payload.spaceKey) : undefined;
  return service.writeRecord(projectKey, versionId, { spaceId, spaceKey });
});

resolver.define("fileBlockers", async (req) => {
  const projectKey = projectKeyFrom(req);
  const versionId = String(req.payload?.versionId ?? "");
  return service.fileBlockers(projectKey, versionId);
});

module.exports = { resolver: resolver.getDefinitions() };
