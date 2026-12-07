import assert from "node:assert/strict";
import { webkit } from "playwright";

const baseURL = process.env.BASE_URL || "http://127.0.0.1:4173";
const browser = await webkit.launch({ headless: true });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
});
const mediaRequests = [];
const playbackRequests = [];
page.on("request", request => {
  if (/\.(m3u8|mp4|m4s|ts)(?:$|\?)/i.test(request.url())) mediaRequests.push(request.url());
  if (request.url().includes("clipviet-playback-api-preview")) playbackRequests.push(request.url());
});

try {
  await page.goto(`${baseURL}/watch/source.html`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => document.querySelector("#title")?.textContent === "Chưa có nội dung");
  const state = await page.locator("#video").evaluate(video => ({
    preload: video.preload,
    src: video.getAttribute("src"),
    currentSrc: video.currentSrc,
    paused: video.paused
  }));
  assert.equal(state.preload, "none");
  assert.equal(state.src, null);
  assert.equal(state.currentSrc, "");
  assert.equal(state.paused, true);
  assert.deepEqual(mediaRequests, [], "empty player must not request HLS/MP4 media");
  assert.deepEqual(playbackRequests, [], "empty player must not call Playback API without a selected video");
  console.log("PASS WebKit iPhone viewport: empty player is idle; no media or Playback API requests");

  await page.goto(baseURL, { waitUntil: "networkidle" });
  await page.route(/\/api\/catalog\/categories/, route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ success: true, data: [], categories: [], count: 0, playbackEnabled: false, empty: true })
  }));
  await page.route(/\/api\/catalog\/videos/, route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ success: true, items: [], page: 1, pageCount: 0, total: 0, limit: 30, playbackEnabled: false, empty: true })
  }));
  await page.reload({ waitUntil: "networkidle" });
  const search = page.locator("#search");
  assert.equal(await search.isVisible(), true, "search must be visible on the homepage");
  assert.match(await page.locator("#empty-state").textContent(), /Chưa có video|Không tìm thấy video/);
  assert.equal(await page.locator("#home-category-grid").isVisible(), false);
  console.log("PASS WebKit iPhone viewport: homepage search and empty catalog state render without unverified categories");
} finally {
  await browser.close();
}
