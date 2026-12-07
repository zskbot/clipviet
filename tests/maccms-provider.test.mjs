import test from "node:test";
import assert from "node:assert/strict";
import {
  ProviderError,
  parseMacCmsPlayUrl,
  groupMacCmsPlayUrls,
  normalizeMacCmsItem,
  listMacCmsVideos,
  getMacCmsCategories,
  getMacCmsVideoById
} from "../lib/maccms-provider.mjs";

const provider = {
  id: "souavzy",
  name: "Souavzy fixture",
  apiUrl: "https://api.souavzy.vip/api.php/provide/vod/"
};

function rightsEnv({ providers = [provider], videoIds = ["42"], playbackMode = "owner_hosted_stream" } = {}) {
  const providerRights = Object.fromEntries(providers.map(item => [
    `maccms:${item.id}`,
    {
      approved: true,
      enabled: true,
      rightsHolder: "Fixture rights holder",
      licenseReference: "FIXTURE-LICENSE-001",
      evidenceUrl: "https://rights.example.test/provider-evidence",
      documentationUrl: "https://rights.example.test/provider-docs",
      expiresAt: "2099-01-01T00:00:00.000Z",
      authMode: "none",
      playbackMode,
      regions: ["VN"]
    }
  ]));
  const videoRights = {};
  for (const item of providers) {
    for (const id of videoIds) {
      videoRights[`maccms:${item.id}:${id}`] = {
        providerId: `maccms:${item.id}`,
        approved: true,
        enabled: true,
        rightsHolder: "Fixture rights holder",
        licenseReference: "FIXTURE-LICENSE-001",
        creator: "Fixture creator",
        sourceContentId: String(id),
        sourceUrl: "https://catalog.example.test/video/" + id,
        evidenceUrl: "https://rights.example.test/video-evidence/" + id,
        expiresAt: "2099-01-01T00:00:00.000Z",
        sourceVerified: true,
        ownershipVerified: true,
        performerAgeVerified: true,
        performerConsentVerified: true,
        permittedUses: ["metadata_only", "owner_hosted_stream"],
        regions: ["VN"]
      };
    }
  }
  return {
    VIDEO_MACCMS_PROVIDERS_JSON: JSON.stringify(providers),
    VIDEO_API_ALLOWED_HOSTS: providers.map(item => new URL(item.apiUrl).hostname).join(","),
    VIDEO_MEDIA_ALLOWED_HOSTS: "media.example.test",
    VIDEO_PROVIDER_RIGHTS_JSON: JSON.stringify(providerRights),
    VIDEO_VIDEO_RIGHTS_JSON: JSON.stringify(videoRights)
  };
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" }
  });
}

test("playlist parser uses the final dollar delimiter and preserves route and episode metadata", () => {
  const parsed = parseMacCmsPlayUrl(
    "Episode $ Special$https://media.example.test/one.m3u8#Episode 2$https://media.example.test/two.m3u8$$$Backup$https://media.example.test/backup.m3u8",
    "Primary$$$Backup"
  );
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].label, "Episode $ Special");
  assert.equal(parsed[0].url, "https://media.example.test/one.m3u8");
  assert.equal(parsed[1].episodeIndex, 1);
  assert.equal(parsed[2].routeIndex, 1);
  assert.equal(parsed[2].lineName, "Backup");

  const groups = groupMacCmsPlayUrls(parsed);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].episodes.map(item => item.name), ["Episode $ Special", "Episode 2"]);
  assert.equal(groups[1].lineName, "Backup");
});

test("playlist parser supplies a fallback label for an empty episode name", () => {
  const [item] = parseMacCmsPlayUrl("$https://media.example.test/video.m3u8");
  assert.equal(item.label, "Tập 1");
});

test("playlist parser ignores malformed entries and non-HTTPS media URLs", () => {
  assert.deepEqual(parseMacCmsPlayUrl("malformed#HTTP$http://media.example.test/a.mp4"), []);
});

test("unapproved AppleCMS providers are never contacted", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; throw new Error("unexpected upstream request"); };
  try {
    const result = await listMacCmsVideos("souavzy", { page: 1 }, {
      VIDEO_MACCMS_PROVIDERS_JSON: JSON.stringify([provider]),
      VIDEO_API_ALLOWED_HOSTS: "api.souavzy.vip"
    });
    assert.deepEqual(result.items, []);
    assert.equal(result.state, "rights_pending");
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("normalized IDs are unique across providers even when upstream vod_id values collide", () => {
  const second = { ...provider, id: "apiyutu", name: "ApiYutu fixture", apiUrl: "https://apiyutu.com/api.php/provide/vod/" };
  const firstItem = normalizeMacCmsItem({ vod_id: 42, vod_name: "First" }, provider, {});
  const secondItem = normalizeMacCmsItem({ vod_id: 42, vod_name: "Second" }, second, {});
  assert.notEqual(firstItem.uid, secondItem.uid);
  assert.equal(firstItem.uid, "souavzy:42");
  assert.equal(secondItem.uid, "apiyutu:42");
});

test("list supports pagination, category and UTF-8 keyword query parameters", async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl;
  globalThis.fetch = async input => {
    requestedUrl = new URL(String(input));
    return jsonResponse({
      code: 1, page: 2, pagecount: 9, total: 81, limit: 10,
      list: [{
        vod_id: 42, vod_name: "Fixture video", type_id: 67, type_name: "Leaf category",
        vod_year: "2026", vod_pic: "https://images.example.test/poster.jpg",
        vod_play_from: "Primary",
        vod_play_url: "Episode 1$https://media.example.test/fixture.m3u8"
      }]
    });
  };
  try {
    const result = await listMacCmsVideos("souavzy", {
      page: 2, categoryId: 67, keyword: "中文"
    }, rightsEnv());
    assert.equal(requestedUrl.searchParams.get("ac"), "detail");
    assert.equal(requestedUrl.searchParams.get("pg"), "2");
    assert.equal(requestedUrl.searchParams.get("t"), "67");
    assert.equal(requestedUrl.searchParams.get("wd"), "中文");
    assert.equal(result.page, 2);
    assert.equal(result.pageCount, 9);
    assert.equal(result.total, 81);
    assert.equal(result.limit, 10);
    assert.equal(result.hasNextPage, true);
    assert.equal(result.items[0].uid, "souavzy:42");
    assert.equal(result.items[0].lines[0].episodes[0].url, "https://media.example.test/fixture.m3u8");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("categories request ac=list and return leaf nodes only", async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl;
  globalThis.fetch = async input => {
    requestedUrl = new URL(String(input));
    return jsonResponse({
      code: 1,
      list: [],
      class: [
        { type_id: 10, type_pid: 0, type_name: "Root" },
        { type_id: 11, type_pid: 10, type_name: "Intermediate" },
        { type_id: 12, type_pid: 11, type_name: "Leaf" },
        { type_id: 20, type_pid: 0, type_name: "Empty root" }
      ]
    });
  };
  try {
    const categories = await getMacCmsCategories("souavzy", rightsEnv());
    assert.equal(requestedUrl.searchParams.get("ac"), "list");
    assert.deepEqual(categories, [{ id: 12, parentId: 11, name: "Leaf" }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("detail uses ids lookup and exposes multiple lines only with playback permission", async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl;
  globalThis.fetch = async input => {
    requestedUrl = new URL(String(input));
    return jsonResponse({
      code: 1, page: 1, pagecount: 1, total: 1, limit: 20,
      list: [{
        vod_id: 42, vod_name: "Detail fixture", type_name: "Fixture",
        vod_play_from: "Primary$$$Backup",
        vod_play_url: "Episode 1$https://media.example.test/main.m3u8$$$Episode 1$https://media.example.test/backup.m3u8"
      }]
    });
  };
  try {
    const result = await getMacCmsVideoById("maccms:souavzy:42", rightsEnv());
    assert.equal(requestedUrl.searchParams.get("ac"), "detail");
    assert.equal(requestedUrl.searchParams.get("ids"), "42");
    assert.equal(result.playbackEnabled, true);
    assert.equal(result.lines.length, 2);
    assert.equal(result.lines[1].lineName, "Backup");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("metadata-only provider approval never returns playable URLs", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => jsonResponse({
    code: 1, page: 1, pagecount: 1, total: 1, limit: 20,
    list: [{
      vod_id: 42, vod_name: "Metadata fixture",
      vod_play_url: "HD$https://media.example.test/video.m3u8"
    }]
  });
  try {
    const env = rightsEnv({ playbackMode: "metadata_only" });
    const result = await getMacCmsVideoById("maccms:souavzy:42", env);
    assert.equal(result.playbackEnabled, false);
    assert.equal(result.videoUrl, "");
    assert.deepEqual(result.lines, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("upstream HTTP failures surface as typed ProviderError after one retry", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; return jsonResponse({ error: "unavailable" }, 503); };
  try {
    await assert.rejects(
      listMacCmsVideos("souavzy", { page: 1 }, rightsEnv()),
      error => error instanceof ProviderError &&
        error.providerId === "souavzy" &&
        error.status === 503 &&
        error.code === "PROVIDER_HTTP_ERROR"
    );
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("an empty upstream search is a successful empty page, not a provider failure", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return jsonResponse({ code: 1, page: 1, pagecount: 0, total: 0, limit: 10, list: [] });
  };
  try {
    const result = await listMacCmsVideos("souavzy", { page: 1, keyword: "no-match" }, rightsEnv());
    assert.equal(calls, 1);
    assert.equal(result.state, "empty");
    assert.deepEqual(result.items, []);
    assert.equal(result.total, 0);
    assert.equal(result.hasNextPage, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("invalid upstream JSON is surfaced as a typed provider error", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("{not-json", {
    status: 200,
    headers: { "content-type": "application/json" }
  });
  try {
    await assert.rejects(
      listMacCmsVideos("souavzy", { page: 1 }, rightsEnv()),
      error => error instanceof ProviderError &&
        error.providerId === "souavzy" &&
        error.code === "PROVIDER_INVALID_JSON"
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("detail lookup returns null for an unknown source-scoped ID without leaking a stream", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => jsonResponse({
    code: 1, page: 1, pagecount: 0, total: 0, limit: 20, list: []
  });
  try {
    assert.equal(await getMacCmsVideoById("maccms:souavzy:missing", rightsEnv()), null);
    assert.equal(await getMacCmsVideoById("souavzy:42", rightsEnv()), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
