import test from "node:test";
import assert from "node:assert/strict";
import metadataWorker from "../workers/catalog-metadata-preview/index.js";
import catalogApiWorker from "../workers/catalog-api/index.js";
import { getProviderCategories, listProviderVideos, mapVideo, parsePlayUrls } from "../workers/catalog-api/applecms.js";

const origin = "https://pr-155.clipviet-live-independent-preview.pages.dev";
const apiUrl = "https://api.souavzy.vip/api.php/provide/vod/";
const providerApproval = (playbackMode = "metadata_only", extra = {}) => ({
  approved: true, enabled: true, rightsHolder: "Licensed Rights Holder",
  licenseReference: "FIXTURE-PROVIDER-LICENSE", evidenceUrl: "https://rights.example/provider.pdf",
  documentationUrl: "https://docs.example/provider", expiresAt: "2099-12-31T23:59:59.000Z",
  regions: ["VN"], authMode: "none", playbackMode, ...extra
});
const videoApproval = (uses = ["metadata_only"], extra = {}) => ({
  providerId: "souavzy", sourceContentId: "42", approved: true, enabled: true,
  rightsHolder: "Licensed Rights Holder", licenseReference: "FIXTURE-VIDEO-LICENSE",
  creator: "Verified Creator", sourceUrl: "https://source.example/video/42",
  evidenceUrl: "https://rights.example/video-42.pdf", expiresAt: "2099-12-31T23:59:59.000Z",
  sourceVerified: true, ownershipVerified: true, performerAgeVerified: true,
  performerConsentVerified: true, permittedUses: uses, regions: ["VN"], ...extra
});
const envFor = (mode = "metadata_only", uses = ["metadata_only"], extra = {}) => ({
  APPLECMS_SOUAVZY_URL: apiUrl,
  VIDEO_PROVIDER_RIGHTS_JSON: JSON.stringify({ souavzy: providerApproval(mode, extra) }),
  VIDEO_VIDEO_RIGHTS_JSON: JSON.stringify({ "souavzy:42": videoApproval(uses) })
});
const fixture = {
  code: 1, page: 1, pagecount: 1, total: 1, limit: 30,
  class: [
    { type_id: 1, type_pid: 0, type_name: "Root" },
    { type_id: 2, type_pid: 1, type_name: "Intermediate" },
    { type_id: 3, type_pid: 2, type_name: "Category" },
    { type_id: 4, type_pid: 0, type_name: "Empty root" }
  ],
  list: [{
    vod_id: 42, vod_name: "Authorized Fixture", type_id: 2, type_name: "Category",
    vod_pic: "https://images.example/poster.jpg", vod_play_from: "Line A$$$Line B",
    vod_play_url: "Episode 1$https://media.example/fixture$token.m3u8$$$Episode 1$https://backup.example/backup.m3u8",
    vod_embed: "https://player.example/embed/42"
  }]
};
function harness() {
  const oldFetch = globalThis.fetch, oldCaches = globalThis.caches;
  let calls = 0;
  const requestedUrls = [];
  globalThis.caches = { default: { match: async () => null, put: async () => null } };
  globalThis.fetch = async input => {
    calls++;
    const u = new URL(String(input));
    requestedUrls.push(u);
    const body = u.searchParams.get("ac") === "list"
      ? { code: 1, class: fixture.class, list: [] }
      : { code: 1, page: 1, pagecount: 1, total: 1, limit: 30, list: fixture.list };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  const request = path => new Request("https://worker.example" + path, { headers: { Origin: origin } });
  return { calls: () => calls, requestedUrls: () => requestedUrls, request, restore: () => { globalThis.fetch = oldFetch; globalThis.caches = oldCaches; } };
}

test("metadata preview status distinguishes configured pending providers", async () => {
  const h = harness();
  try {
    const response = await metadataWorker.fetch(h.request("/api/providers"), { APPLECMS_SOUAVZY_URL: apiUrl });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.find(item => item.id === "souavzy").status, "PENDING_RIGHTS");
    assert.equal(body.data.find(item => item.id === "souavzy").operationalState, "NOT_CHECKED");
    assert.equal(h.calls(), 0);
  } finally { h.restore(); }
});

test("metadata worker refuses provider requests before network access without provider rights", async () => {
  const h = harness();
  try {
    const response = await metadataWorker.fetch(h.request("/api/catalog/videos?sourceId=souavzy"), { APPLECMS_SOUAVZY_URL: apiUrl });
    const body = await response.json();
    assert.equal(response.status, 403);
    assert.equal(body.error, "No provider is approved for metadata access");
    assert.equal(body.code, "PROVIDER_RIGHTS_PENDING");
    assert.equal(h.calls(), 0);
  } finally { h.restore(); }
});

test("metadata worker returns per-video approved metadata without playback URLs", async () => {
  const h = harness();
  try {
    const response = await metadataWorker.fetch(h.request("/api/catalog/videos?sourceId=souavzy"), envFor());
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.items.length, 1);
    assert.equal(body.items[0].rightsStatus, "METADATA_APPROVED");
    assert.equal(body.items[0].playbackEnabled, false);
    assert.equal(h.requestedUrls()[0].searchParams.has("limit"), false);
    assert.equal(JSON.stringify(body).includes("fixture.m3u8"), false);
    assert.equal(JSON.stringify(body).includes("player.example"), false);
  } finally { h.restore(); }
});

test("metadata worker playback endpoint returns an owner-hosted URL only when exact host and per-video use are approved", async () => {
  const h = harness();
  try {
    const allowedEnv = envFor("owner_hosted_stream", ["metadata_only", "owner_hosted_stream"], { mediaHosts: ["media.example", "backup.example"] });
    const response = await metadataWorker.fetch(h.request("/api/providers/souavzy/videos/42/playback"), allowedEnv);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.sources.length, 2);
    assert.equal(body.data.sources[0].name, "Line A");
    assert.equal(body.data.sources[0].episodes[0].url, "https://media.example/fixture$token.m3u8");
    assert.equal(body.data.sources[1].name, "Line B");
    assert.equal(body.data.sources[1].episodes[0].url, "https://backup.example/backup.m3u8");
    const denied = await metadataWorker.fetch(h.request("/api/providers/souavzy/videos/42/playback"), envFor("owner_hosted_stream", ["metadata_only", "owner_hosted_stream"], { mediaHosts: [] }));
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).code, "MEDIA_HOST_NOT_APPROVED");
  } finally { h.restore(); }
});

test("legacy catalog API worker denies providers without rights before upstream access", async () => {
  const h = harness();
  try {
    const request = new Request("https://worker.example/api/catalog/videos?sourceId=souavzy", { headers: { Origin: "https://pr-155.clipviet-live-preview.pages.dev" } });
    const response = await catalogApiWorker.fetch(request, { APPLECMS_SOUAVZY_URL: apiUrl });
    assert.equal(response.status, 403);
    const body = await response.json();
    assert.equal(body.error, "All eligible providers failed");
    assert.equal(body.providerId, "souavzy");
    assert.equal(h.calls(), 0);
  } finally { h.restore(); }
});


test("AppleCMS playback parser preserves signed URL dollars and keeps route groups aligned", () => {
  const lines = parsePlayUrls(
    "Premium$HD$https://media.example/first$signature.m3u8#Episode 2$https://media.example/second.m3u8$$$Backup$https://media.example/backup.m3u8",
    "Primary$$$Fallback"
  );
  assert.equal(lines.length, 2);
  assert.equal(lines[0].lineName, "Primary");
  assert.equal(lines[0].episodes[0].name, "Premium$HD");
  assert.equal(lines[0].episodes[0].url, "https://media.example/first$signature.m3u8");
  assert.equal(lines[1].lineName, "Fallback");
  assert.equal(lines[1].episodes[0].url, "https://media.example/backup.m3u8");
});

test("AppleCMS metadata maps triple-dollar route names without corrupting the second route", () => {
  const env = envFor();
  const mapped = mapVideo(
    { id: "souavzy", name: "Souavzy Main" },
    { ...fixture.list[0], vod_play_from: "Line A$$$Line B" },
    env
  );
  assert.deepEqual(mapped.lines.map(line => line.lineName), ["Line A", "Line B"]);
});

test("AppleCMS pagination follows provider response limit and does not force a page size", async () => {
  const oldFetch = globalThis.fetch, oldCaches = globalThis.caches;
  let requestedUrl;
  globalThis.caches = { default: { match: async () => null, put: async () => null } };
  globalThis.fetch = async input => {
    requestedUrl = new URL(String(input));
    return new Response(JSON.stringify({
      code: 1, page: 2, pagecount: 4, total: 35, limit: 10, list: fixture.list
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const result = await listProviderVideos("souavzy", { page: 2, categoryId: 12, keyword: "中文" }, envFor());
    assert.equal(requestedUrl.searchParams.get("ac"), "detail");
    assert.equal(requestedUrl.searchParams.get("pg"), "2");
    assert.equal(requestedUrl.searchParams.get("t"), "12");
    assert.equal(requestedUrl.searchParams.get("wd"), "中文");
    assert.equal(requestedUrl.searchParams.has("limit"), false);
    assert.equal(result.pageCount, 4);
    assert.equal(result.limit, 10);
  } finally {
    globalThis.fetch = oldFetch;
    globalThis.caches = oldCaches;
  }
});

test("AppleCMS category API returns only non-root leaf categories", async () => {
  const oldFetch = globalThis.fetch, oldCaches = globalThis.caches;
  globalThis.caches = { default: { match: async () => null, put: async () => null } };
  globalThis.fetch = async () => new Response(JSON.stringify({
    code: 1,
    class: [
      { type_id: 10, type_pid: 0, type_name: "Root" },
      { type_id: 11, type_pid: 10, type_name: "Intermediate" },
      { type_id: 12, type_pid: 11, type_name: "Leaf" },
      { type_id: 13, type_pid: 0, type_name: "Empty root" }
    ],
    list: []
  }), { status: 200, headers: { "content-type": "application/json" } });
  try {
    const categories = await getProviderCategories("souavzy", envFor());
    assert.deepEqual(categories, [{ id: 12, parentId: 11, name: "Leaf" }]);
  } finally {
    globalThis.fetch = oldFetch;
    globalThis.caches = oldCaches;
  }
});


test("metadata Worker categories return only non-root leaf categories", async () => {
  const h = harness();
  try {
    const response = await metadataWorker.fetch(h.request("/api/catalog/categories?sourceId=souavzy"), envFor());
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(body.data.map(item => item.id), [3]);
  } finally { h.restore(); }
});
