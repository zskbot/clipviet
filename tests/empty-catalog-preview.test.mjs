import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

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
  assert.match(app, /DANH MỤC ĐÃ XÁC MINH/);
});

test("source player starts without a media source and waits for a selected video", async () => {
  const player = await read("../site/watch/source-player.js");
  assert.match(player, /video\.preload = "none"/);
  assert.match(player, /video\.removeAttribute\("src"\)/);
  assert.match(player, /if \(!sourceId \|\| !vodId\)/);
  assert.match(player, /Chưa có nội dung/);
  assert.ok(player.indexOf('if (!isPlaybackAuthorized(data))') < player.indexOf('renderLines();'));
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
  assert.doesNotMatch(manifest, /https?:\/\//i);
});
