import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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
const hlsLibraryRequests = [];
page.on("request", request => {
  if (/\.(m3u8|mp4|m4s|ts)(?:$|\?)/i.test(request.url())) mediaRequests.push(request.url());
  if (request.url().includes("clipviet-playback-api-preview")) playbackRequests.push(request.url());
  if (request.url().includes("hls.js")) hlsLibraryRequests.push(request.url());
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
  assert.deepEqual(hlsLibraryRequests, [], "empty player must not download HLS.js before an approved HLS source is selected");
  console.log("PASS WebKit iPhone viewport: empty player is idle; no media or Playback API requests");

  await page.route(/\/api\/catalog\/categories/, route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ success: true, data: [], categories: [], count: 0, playbackEnabled: false, empty: true })
  }));
  await page.route(/\/api\/catalog\/videos/, route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ success: true, items: [], page: 1, pageCount: 0, total: 0, limit: 30, playbackEnabled: false, empty: true })
  }));
  await page.goto(baseURL, { waitUntil: "networkidle" });
  await page.locator("#confirm-age").click();
  const search = page.locator("#search");
  assert.equal(await search.isVisible(), true, "search must be visible on the homepage");
  assert.match(await page.locator("#empty-state").textContent(), /Chưa có video|Không tìm thấy video/);
  assert.equal(await page.locator("#home-category-grid").isVisible(), false);
  console.log("PASS WebKit iPhone viewport: homepage search and empty catalog state render without unverified categories");

  const fixturePage = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
  });
  const fixtureRequests = [];
  fixturePage.on("request", request => {
    if (request.url().includes("/__fixtures__/hls/")) fixtureRequests.push(request.url());
  });
  const manifest = await readFile(new URL("../fixtures/hls/authorized-sample.m3u8", import.meta.url), "utf8");
  const segment = await readFile(new URL("../fixtures/hls/segment-000.ts", import.meta.url));
  await fixturePage.route(/clipviet-playback-api-preview/, route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({
      success: true,
      data: {
        title: "Synthetic HLS fixture",
        sourceName: "Local authorized test fixture",
        rightsVerified: true,
        rightsStatus: "APPROVED",
        rightsExpiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        playbackEnabled: true,
        playbackRightsApproved: true,
        lines: [{
          name: "Fixture",
          episodes: [{
            name: "Synthetic one-second sample",
            type: "hls",
            url: baseURL + "/__fixtures__/hls/authorized-sample.m3u8"
          }]
        }]
      }
    })
  }));
  await fixturePage.route("**/__fixtures__/hls/authorized-sample.m3u8", route => route.fulfill({
    status: 200,
    contentType: "application/vnd.apple.mpegurl",
    body: manifest
  }));
  await fixturePage.route("**/__fixtures__/hls/segment-000.ts", route => route.fulfill({
    status: 200,
    contentType: "video/mp2t",
    body: segment
  }));
  await fixturePage.goto(`${baseURL}/watch/source.html?sourceId=fixture&vodId=authorized-001`, { waitUntil: "networkidle" });
  await fixturePage.waitForFunction(() => {
    const video = document.querySelector("#video");
    return video && (video.getAttribute("src") || video.currentSrc);
  });
  await fixturePage.waitForFunction(() => document.querySelector("#title")?.textContent === "Synthetic HLS fixture");
  const beforePlay = await fixturePage.locator("#video").evaluate(video => ({ paused: video.paused, src: video.getAttribute("src"), currentSrc: video.currentSrc }));
  assert.equal(beforePlay.paused, true, "an approved source must not autoplay before the user presses Play");
  assert.ok((beforePlay.src || beforePlay.currentSrc).includes("/__fixtures__/hls/authorized-sample.m3u8") || (beforePlay.src || beforePlay.currentSrc).startsWith("blob:"));
  await fixturePage.locator("#play-now").waitFor({ state: "visible" });
  await fixturePage.locator("#play-now").click();
  await fixturePage.waitForFunction(() => {
    const video = document.querySelector("#video");
    return video && video.readyState >= 2 && video.videoWidth > 0;
  }, undefined, { timeout: 12000 });
  const decodedFrame = await fixturePage.locator("#video").evaluate(video => ({
    readyState: video.readyState,
    videoWidth: video.videoWidth,
    videoHeight: video.videoHeight,
    paused: video.paused
  }));
  assert.ok(decodedFrame.readyState >= 2, "the fixture must reach HAVE_CURRENT_DATA");
  assert.ok(decodedFrame.videoWidth > 0 && decodedFrame.videoHeight > 0, "the browser must decode a real video frame");
  assert.equal(decodedFrame.paused, false, "the fixture must start only after the explicit user Play action");
  assert.ok(fixtureRequests.some(url => url.endsWith("/authorized-sample.m3u8")), "Safari engine must request the approved HLS manifest after a user Play action");
  assert.ok(fixtureRequests.some(url => url.endsWith("/segment-000.ts")), "Safari engine must request the approved local HLS segment after a user Play action");
  console.log("PASS WebKit iPhone viewport: approved local HLS fixture decodes a frame after user Play");
  await fixturePage.close();
} finally {
  await browser.close();
}
