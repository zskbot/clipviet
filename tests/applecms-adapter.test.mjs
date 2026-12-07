import test from "node:test";
import assert from "node:assert/strict";
import {
  APPLECMS_QUARANTINE,
  ProviderError,
  createAppleCmsProvider,
  leafCategories,
  mapVideo,
  parsePlayUrls,
  providerStatus,
} from "../src/providers/applecms/adapter.mjs";

const video = (id = 7, extra = {}) => ({
  vod_id: id, vod_name: "Fixture title", type_id: "12", type_id_1: "2",
  type_name: "Leaf", vod_pic: "https://fixtures.example/poster.jpg",
  vod_year: "2025", vod_content: "", vod_blurb: "Fallback summary",
  vod_hits: "42", ...extra,
});
const response = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});
const approvedConfig = (id = "fixture") => ({
  id, baseUrl: "https://fixture.example/api.php/provide/vod/",
  quarantined: false,
  rights: { status: "METADATA_ONLY", metadataApproved: true, playbackApproved: false },
});

test("leaf category filtering removes parent groups but retains leaf categories", () => {
  const categories = leafCategories([
    { type_id: 1, type_pid: 0, type_name: "Parent" },
    { type_id: 2, type_pid: 1, type_name: "Child" },
    { type_id: 3, type_pid: 0, type_name: "Standalone" },
  ]);
  assert.deepEqual(categories.map((item) => item.id), [2, 3]);
});

test("video mapper namespaces IDs and falls back to blurb", () => {
  const mapped = mapVideo(video("7"), "souavzy");
  assert.equal(mapped.uid, "souavzy:7");
  assert.equal(mapped.description, "Fallback summary");
  assert.equal(mapped.year, "2025");
});

test("same upstream id from two providers remains distinct", () => {
  const first = mapVideo(video("7"), "provider-a");
  const second = mapVideo(video("7"), "provider-b");
  assert.notEqual(first.uid, second.uid);
});

test("playlist parser uses lastIndexOf for dollar signs inside URLs", () => {
  const lines = parsePlayUrls("Episode$https://cdn.example/path/$token/index.m3u8", "Main");
  assert.equal(lines[0].episodes[0].name, "Episode");
  assert.equal(lines[0].episodes[0].url, "https://cdn.example/path/$token/index.m3u8");
});

test("playlist parser handles multiple lines and multiple episodes", () => {
  const lines = parsePlayUrls(
    "Part 1$https://a.example/1.m3u8#Part 2$https://a.example/2.m3u8$$$Part 1$https://b.example/1.m3u8",
    "Primary$$$Backup",
  );
  assert.equal(lines.length, 2);
  assert.equal(lines[0].lineName, "Primary");
  assert.equal(lines[0].episodes.length, 2);
  assert.equal(lines[1].lineName, "Backup");
  assert.equal(lines[1].episodes[0].url, "https://b.example/1.m3u8");
});

test("categories, list, search, detail and pagination use AppleCMS contract", async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(new URL(url));
    const ac = new URL(url).searchParams.get("ac");
    if (ac === "list") return response({ code: 1, class: [
      { type_id: 1, type_pid: 0, type_name: "Parent" },
      { type_id: 2, type_pid: 1, type_name: "Leaf" },
    ] });
    return response({ code: 1, page: 2, pagecount: 8, total: 73, limit: 10, list: [video()] });
  };
  const provider = createAppleCmsProvider(approvedConfig(), fetchImpl);
  assert.equal((await provider.getCategories())[0].id, 2);
  const page = await provider.list({ page: 2, categoryId: 2 });
  assert.equal(page.pageCount, 8);
  assert.equal(page.limit, 10);
  assert.equal(page.items[0].uid, "fixture:7");
  await provider.search("từ khóa có dấu");
  assert.equal(urls[2].searchParams.get("wd"), "từ khóa có dấu");
  assert.equal(urls[2].searchParams.get("ac"), "detail");
  assert.equal(await provider.getById("7").then((item) => item.id), "7");
});

test("upstream HTTP failures are surfaced as ProviderError with source id", async () => {
  const provider = createAppleCmsProvider(approvedConfig("upstream"), async () => response({}, 503));
  await assert.rejects(provider.list(), (error) =>
    error instanceof ProviderError && error.providerId === "upstream" && /HTTP 503/.test(error.message));
});

test("quarantined providers make zero upstream requests", async () => {
  let calls = 0;
  const quarantined = APPLECMS_QUARANTINE[0];
  const provider = createAppleCmsProvider({ ...quarantined, baseUrl: "https://must-not-call.example/" }, async () => {
    calls++;
    return response({ code: 1, list: [] });
  });
  await assert.rejects(provider.getCategories(), /quarantined/i);
  await assert.rejects(provider.list(), /quarantined/i);
  await assert.rejects(provider.search("fixture"), /quarantined/i);
  await assert.rejects(provider.getById("1"), /quarantined/i);
  assert.equal(calls, 0);
});

test("provider status never probes quarantined sources", () => {
  const status = providerStatus({ APPLECMS_SOUAVZY_URL: "https://example.invalid/" });
  assert.equal(status.length, 5);
  assert.equal(status[0].configured, true);
  assert.equal(status[0].status, "PENDING_RIGHTS");
  assert.equal(status[0].operationalState, "NOT_CHECKED");
  assert.equal(status.every((item) => item.quarantined && !item.playbackEnabled), true);
});

test("playback remains blocked without separate provider and per-video rights", async () => {
  let calls = 0;
  const provider = createAppleCmsProvider(approvedConfig(), async () => {
    calls++;
    return response({ code: 1, list: [video(7, { vod_play_url: "HD$https://fixture.example/video.m3u8" })] });
  });
  await assert.rejects(provider.getPlayback("7", { approved: false }), /Playback is blocked/);
  assert.equal(calls, 0);
});

test("approved playback only returns HTTPS media URLs on the per-video host allowlist", async () => {
  const config = approvedConfig("licensed-fixture");
  config.rights = { status: "PLAYBACK_APPROVED", metadataApproved: true, playbackApproved: true };
  const provider = createAppleCmsProvider(config, async () => response({
    code: 1,
    list: [video(9, {
      vod_play_from: "Primary",
      vod_play_url: "Allowed$https://media.example.test/allowed.m3u8#Blocked$https://other.example.test/blocked.m3u8#Insecure$http://media.example.test/insecure.m3u8",
    })],
  }));
  const lines = await provider.getPlayback("9", {
    approved: true,
    playbackMode: "owner_hosted_stream",
    permittedUses: ["metadata_only", "owner_hosted_stream"],
    expiresAt: "2099-01-01T00:00:00.000Z",
    territories: ["VN"],
    mediaHosts: ["media.example.test"],
  });
  assert.equal(lines.length, 1);
  assert.equal(lines[0].episodes.length, 1);
  assert.equal(lines[0].episodes[0].url, "https://media.example.test/allowed.m3u8");
});

test("upstream retries once with the required adapter User-Agent", async () => {
  let calls = 0;
  let userAgent = "";
  const provider = createAppleCmsProvider(approvedConfig("retry-fixture"), async (_url, options) => {
    calls++;
    userAgent = options.headers["User-Agent"];
    if (calls === 1) return response({}, 503);
    return response({ code: 1, page: 1, pagecount: 0, total: 0, limit: 10, list: [] });
  });
  const result = await provider.list();
  assert.equal(calls, 2);
  assert.equal(userAgent, "ClipViet-AppleCMS-Adapter/1.0");
  assert.equal(result.page, 1);
});
