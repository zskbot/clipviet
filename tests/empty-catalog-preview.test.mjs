import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import metadataWorker from "../workers/catalog-metadata-preview/index.js";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("homepage exposes search and does not advertise unverified provider categories", async () => {
  const html = await read("../site/index.html");
  assert.match(html, /<form id="search-form"/);
  assert.match(html, /id="home-category-grid"[^>]*hidden/);
  assert.match(html, /Danh mục sẽ xuất hiện khi có nguồn metadata được cấp quyền/);
  assert.doesNotMatch(html, /Xvideos|Xnxx|Không Che|JAV HD/);
});

test("empty catalog and search have explicit Vietnamese empty states", async () => {
  const app = await read("../site/app.js");
  assert.match(app, /Chưa có video\./);
  assert.match(app, /Không tìm thấy video phù hợp\./);
  assert.match(app, /METADATA ĐÃ DUYỆT/);
});

test("source player starts without a media source and waits for a selected video", async () => {
  const player = await read("../site/watch/source-player.js");
  const playerHtml = await read("../site/watch/source.html");
  assert.match(player, /video\.preload = "none"/);
  assert.match(player, /video\.removeAttribute\("src"\)/);
  assert.match(player, /if \(!sourceId \|\| !vodId\)/);
  assert.match(player, /Chưa có nội dung/);
  assert.doesNotMatch(playerHtml, /cdn\.jsdelivr\.net\/npm\/hls\.js/);
  assert.ok(player.indexOf('if (!isPlaybackAuthorized(data))') < player.indexOf('renderLines();'));
});

test("metadata API returns typed empty category and video lists without any upstream fetch", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("upstream must not be contacted when no provider is approved"); };
  try {
    const categories = await metadataWorker.fetch(new Request("https://worker.example/api/catalog/categories"), {});
    const categoriesBody = await categories.json();
    assert.equal(categories.status, 200);
    assert.equal(categoriesBody.success, true);
    assert.deepEqual(categoriesBody.data, []);
    assert.deepEqual(categoriesBody.categories, []);
    assert.equal(categoriesBody.count, 0);
    assert.equal(categoriesBody.playbackEnabled, false);

    const videos = await metadataWorker.fetch(new Request("https://worker.example/api/catalog/videos?page=1"), {});
    const videosBody = await videos.json();
    assert.equal(videos.status, 200);
    assert.equal(videosBody.success, true);
    assert.deepEqual(videosBody.items, []);
    assert.equal(videosBody.total, 0);
    assert.equal(videosBody.page, 1);
    assert.equal(videosBody.pageCount, 0);
    assert.equal(videosBody.playbackEnabled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("metadata preview returns a typed empty catalog before upstream fetch when no provider is approved", async () => {
  const worker = await read("../workers/catalog-metadata-preview/index.js");
  assert.match(worker, /function approvedProviderIds\(env, explicitId\)/);
  assert.match(worker, /NO_APPROVED_METADATA_SOURCE/);
  assert.match(worker, /success: true, data: \[\], categories: \[\], count: 0/);
  assert.match(worker, /success: true, provider: null, items: \[\], page, pageCount: 0, total: 0/);
  assert.ok(worker.indexOf("if (!ids.length)") < worker.indexOf("const data = await categories(id, env)"));
});

test("the HLS fixture is a local manifest and does not point at third-party media", async () => {
  const manifest = await read("../tests/fixtures/hls/authorized-sample.m3u8");
  assert.match(manifest, /#EXTM3U/);
  assert.match(manifest, /#EXT-X-ENDLIST/);
  assert.match(manifest, /segment-000\.ts/);
  assert.doesNotMatch(manifest, /https?:\/\//i);
  const segment = await readFile(new URL("../tests/fixtures/hls/segment-000.ts", import.meta.url));
  assert.ok(segment.byteLength > 500, "synthetic HLS segment must be present");
});
