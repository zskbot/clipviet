const video = document.querySelector("#fixture-video");
const status = document.querySelector("#fixture-status");
const switchButton = document.querySelector("#fixture-switch");
const result = document.querySelector("#fixture-result");
const base64 = "R0AREABC8CUAAcEAAP8B/wAB/IAUSBIBBkZGbXBlZwlTZXJ2aWNlMDF3fEPK//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////9HQAAQAACwDQABwQAAAAHwACqxBLL//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////0dQABAAArASAAHBAADhAPAAG+EA8AAVvU1W////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////R0EAMAdQAAB7DH4AAAAB4AAAgIAFIQAH2GEAAAABCfAAAAABZ0LACtxH+fARAAADAAEAAAMAAo8SJ4AAAAABaM48gAAAAQYF//+c3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE2NCByMzEwOCAzMWUxOWY5IC0gSC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlsZWZ0IDIwMDMtMjAyMyAtIGh0dHA6Ly93d3cudmlkZW9sYW5HAQARLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0wIHJlZj0xIGRlYmxvY2s9MDowOjAgYW5hbHlzZT0wOjAgbWU9ZGlhIHN1Ym1lPTAgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MCBtZV9yYW5nZT0xNiBjaHJvbWFfbWU9MSB0cmVsbGlzPTAgOHg4ZGN0PTAgY3FtPTAgZGVhZHpvbmU9MjEsMTEgZmFzdEcBABJfcHNraXA9MSBjaHJvbWFfcXBfb2Zmc2V0PTAgdGhyZWFkcz0xIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MCB3ZWlnaHRwPTAga2V5aW50PTEga2V5aW50X21pbj0xIHNjRwEAE2VuZWN1dD0wIGludHJhX3JlZnJlc2g9MCByY19sb29rYWhlYWQ9MCByYz1jYnIgbWJ0cmVlPTAgYml0cmF0ZT01IHJhdGV0b2w9MS4wIHFjb21wPTAuNjAgcXBtaW49MCBxcG1heD02OSBxcHN0ZXA9NCB2YnZfbWF4cmF0ZT01IHZidl9idWZzaXplPTEwIG5hbF9ocmQ9bm9uZSBmaWxsZXI9MCBpcF9yYXRpbz0xLjQwIGFxPTBHAQA0nQD///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////8AgAAAAWWIhAaokwoAA/vyTycnXXXXXXXXgA==";
let hls = null;
let watchdog = null;
let routeIndex = 0;
let routeUrls = [];
let goodSegmentUrl = "";

function say(message) { status.textContent = message; }
function destroyPlayer() {
  if (watchdog) { clearTimeout(watchdog); watchdog = null; }
  if (hls) { hls.destroy(); hls = null; }
  video.pause();
  video.removeAttribute("src");
  video.load();
}
function setResult(ok, message) {
  result.dataset.state = ok ? "pass" : "fail";
  result.textContent = (ok ? "PASS · " : "CHECK · ") + message;
}
function startWatchdog() {
  if (watchdog) clearTimeout(watchdog);
  watchdog = setTimeout(() => {
    if (video.readyState < 2 || video.videoWidth < 1) {
      say("Timeout 12 giây: chưa có frame. Thử đổi tuyến.");
      setResult(false, "watchdog phát hiện player chưa ready");
    }
  }, 12000);
}
function markReady() {
  if (watchdog) { clearTimeout(watchdog); watchdog = null; }
  if (video.readyState >= 2 && video.videoWidth > 0) {
    say("Đã nhận frame · " + video.videoWidth + "×" + video.videoHeight);
    setResult(true, "readyState ≥ 2 và videoWidth > 0");
  }
}
function loadRoute(index) {
  destroyPlayer();
  routeIndex = index % routeUrls.length;
  switchButton.textContent = "ĐỔI TUYẾN (" + (routeIndex + 1) + "/2)";
  say("Đang nạp fixture route " + (routeIndex + 1) + "…");
  startWatchdog();
  video.addEventListener("loadeddata", markReady, { once: true });
  video.addEventListener("playing", markReady, { once: true });
  video.onerror = () => {
    say("Route lỗi. Hãy dùng nút Đổi tuyến để kiểm tra failover.");
    setResult(false, "media error event");
  };
  const manifestUrl = routeUrls[routeIndex];
  if (video.canPlayType("application/vnd.apple.mpegurl")) {
    video.src = manifestUrl;
    video.load();
  } else if (window.Hls && window.Hls.isSupported()) {
    hls = new Hls({ enableWorker: true, manifestLoadingTimeOut: 5000, fragLoadingTimeOut: 5000 });
    hls.loadSource(manifestUrl);
    hls.attachMedia(video);
    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (data.fatal) {
        say("HLS fatal error. Có thể đổi tuyến.");
        setResult(false, "HLS fatal: " + data.details);
      }
    });
  } else {
    say("Trình duyệt không hỗ trợ HLS trong fixture này.");
    setResult(false, "HLS unsupported");
  }
}
function makeManifest(segmentUrl) {
  const body = "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:0\n#EXTINF:1.0,\n" + segmentUrl + "\n#EXT-X-ENDLIST\n";
  return URL.createObjectURL(new Blob([body], { type: "application/vnd.apple.mpegurl" }));
}
try {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  goodSegmentUrl = URL.createObjectURL(new Blob([bytes], { type: "video/mp2t" }));
  const brokenSegment = URL.createObjectURL(new Blob(["missing segment"], { type: "text/plain" }));
  const brokenManifest = makeManifest(brokenSegment + "-revoked");
  const goodManifest = makeManifest(goodSegmentUrl);
  routeUrls = [brokenManifest, goodManifest];
  switchButton.addEventListener("click", () => loadRoute(routeIndex + 1));
  loadRoute(0);
} catch (error) {
  say("Không thể khởi tạo fixture: " + error.message);
  setResult(false, "fixture initialization failed");
}
window.addEventListener("pagehide", () => {
  destroyPlayer();
  routeUrls.forEach(URL.revokeObjectURL);
  if (goodSegmentUrl) URL.revokeObjectURL(goodSegmentUrl);
});
