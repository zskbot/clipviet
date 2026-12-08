import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("../site/video/jasna.html", import.meta.url), "utf8");
const ui = readFileSync(new URL("../site/video/jasna.js", import.meta.url), "utf8");
const bridge = readFileSync(new URL("../tools/jasna-bridge/bridge.py", import.meta.url), "utf8");
const player = readFileSync(new URL("../site/watch/source-player.js", import.meta.url), "utf8");

test("Jasna UI is a local GPU bridge and does not claim browser/iPhone execution", () => {
  assert.match(page, /127\\.0\\.0\\.1:8765/);
  assert.match(page, /iPhone Safari/);
  assert.match(page, /rights-confirm/);
  assert.match(page, /consent-confirm/);
});
test("browser sends files only to loopback and does not persist the access token", () => {
  assert.match(ui, /http:\\/\\/127\\.0\\.0\\.1:8765/);
  assert.match(ui, /X-ClipViet-Token/);
  assert.doesNotMatch(ui, /localStorage|sessionStorage|document\\.cookie/);
  assert.doesNotMatch(ui, /https?:\\/\\/[^"]+\\/jobs/);
});
test("local bridge is loopback-only, token-protected, rights-gated and shell-free", () => {
  assert.match(bridge, /HOST = "127\\.0\\.0\\.1"/);
  assert.match(bridge, /hmac\\.compare_digest/);
  assert.match(bridge, /X-ClipViet-Rights-Attested/);
  assert.match(bridge, /X-ClipViet-Consent-Attested/);
  assert.match(bridge, /shell=False/);
  assert.match(bridge, /subprocess\\.run\\(/);
});

test("direct source player uses provider-returned HTTPS streams without ClipViet approval flags", () => {
  assert.match(player, /function isPlaybackAvailable/);
  assert.match(player, /CATALOG_API/);
  assert.match(player, /url\\.protocol === "https:"/);
  assert.doesNotMatch(player, /rightsVerified === true|rightsStatus === "APPROVED"|playbackRightsApproved === true/);
});

test("Play control is enabled only after a real HTTPS source is found", () => {
  const watchPage = readFileSync(new URL("../site/watch/source.html", import.meta.url), "utf8");
  assert.match(watchPage, /id="play-now"[^>]*disabled/);
  const availableCheck = player.indexOf("if (!isPlaybackAvailable(data))");
  const validateUrl = player.indexOf("mediaUrl = new URL(episode.url)");
  const revealButton = player.indexOf("playNowButton.disabled = false");
  assert.ok(availableCheck >= 0 && validateUrl > availableCheck && revealButton > validateUrl);
  assert.match(player, /if \\(!video\\.currentSrc && !video\\.src\\)/);
});
