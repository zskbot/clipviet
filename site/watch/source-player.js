const params = new URLSearchParams(location.search);
const PLAYBACK_API = "https://clipviet-playback-api-preview.huynhthuongg2505-f9b.workers.dev";
const sourceId = params.get("sourceId");
const vodId = params.get("vodId");
const $ = (id) => document.getElementById(id);
const video = $("video");
const status = $("status");
const title = $("title");
const qualitySelect = $("quality");
const resolutionLabel = $("resolution");
let data = null;
let lineIndex = 0;
let episodeIndex = 0;
let hls = null;
let watchdog = null;
let selectedQuality = "auto";
let hlsScriptPromise = null;
function loadHlsLibrary() {
  if (window.Hls) return Promise.resolve(window.Hls);
  if (hlsScriptPromise) return hlsScriptPromise;
  hlsScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/hls.js@1";
    script.crossOrigin = "anonymous";
    script.onload = () => window.Hls ? resolve(window.Hls) : reject(new Error("Không khởi tạo được HLS.js"));
    script.onerror = () => reject(new Error("Không tải được bộ giải mã HLS"));
    document.head.append(script);
  });
  return hlsScriptPromise;
}
// Only offer manual resolution levels advertised by the active HLS manifest.
const imageDefaults = { brightness: 100, contrast: 100, saturation: 100 };
const imageSettings = { ...imageDefaults };

function say(message) { status.textContent = message; }

function isPlaybackAuthorized(record) {
  const expiry = Date.parse(record?.rightsExpiresAt || record?.licenseExpiresAt || "");
  return record?.rightsVerified === true && record?.rightsStatus === "APPROVED" &&
    Number.isFinite(expiry) && expiry > Date.now() &&
    record?.playbackEnabled === true && record?.playbackRightsApproved === true;
}

function setResolution(width, height) {
  resolutionLabel.textContent = width && height ? "ĐỘ PHÂN GIẢI: " + width + "×" + height : "ĐỘ PHÂN GIẢI: ĐANG NHẬN…";
}
function setImageFilter() {
  video.style.filter = `brightness(${imageSettings.brightness}%) contrast(${imageSettings.contrast}%) saturate(${imageSettings.saturation}%)`;
  for (const key of Object.keys(imageDefaults)) {
    const input = $(key);
    const output = $(key + "-value");
    if (input) input.value = String(imageSettings[key]);
    if (output) output.value = imageSettings[key] + "%";
  }
}
function setSettings(open) {
  $("player-settings").hidden = !open;
  $("settings-toggle").setAttribute("aria-expanded", String(open));
}
function resetQuality(label = "Tự động") {
  qualitySelect.replaceChildren();
  const option = document.createElement("option");
  option.value = "auto";
  option.textContent = label;
  qualitySelect.append(option);
  qualitySelect.value = "auto";
  qualitySelect.disabled = true;
}
function renderQualityLevels(levels) {
  qualitySelect.replaceChildren();
  const auto = document.createElement("option");
  auto.value = "auto";
  auto.textContent = "Tự động · Adaptive";
  qualitySelect.append(auto);
  const sorted = levels.map((level, index) => ({ ...level, index }))
    .filter((item) => Number(item.height) > 0)
    .sort((a, b) => a.height - b.height || b.bitrate - a.bitrate);
  const heights = new Set();
  for (const item of sorted) {
    if (heights.has(item.height)) continue;
    heights.add(item.height);
    const option = document.createElement("option");
    option.value = String(item.index);
    option.textContent = item.height >= 2160 ? "4K · 2160p" : item.height >= 1440 ? "2K · 1440p" : item.height >= 1080 ? "Full HD · 1080p" : item.height >= 720 ? "HD · 720p" : item.height + "p";
    qualitySelect.append(option);
  }
  qualitySelect.disabled = sorted.length === 0;
  if (heights.size) $("quality-note").textContent = "Nguồn có các mức thực tế: " + [...heights].map((height) => height + "p").join(" / ") + ". Auto tự điều chỉnh theo băng thông.";
}
function destroy() {
  selectedQuality = "auto";
  if (watchdog) { clearTimeout(watchdog); watchdog = null; }
  if (hls) { hls.destroy(); hls = null; }
  video.pause();
  video.removeAttribute("src");
  video.load();
  video.onerror = null;
  video.onloadeddata = null;
  video.onplaying = null;
  resetQuality("Tự động");
  setResolution(0, 0);
}
function currentEpisode() { return data?.lines?.[lineIndex]?.episodes?.[episodeIndex] || null; }
function renderLines() {
  const select = $("line");
  select.replaceChildren();
  data.lines.forEach((line, index) => {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent = line.name;
    select.append(option);
  });
  select.value = String(lineIndex);
  $("switch").hidden = data.lines.length < 2;
}
function renderEpisodes() {
  const root = $("episodes");
  root.replaceChildren();
  (data.lines[lineIndex]?.episodes || []).forEach((episode, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = episode.name;
    button.setAttribute("aria-pressed", String(index === episodeIndex));
    button.addEventListener("click", () => { episodeIndex = index; renderEpisodes(); play(); });
    root.append(button);
  });
}
function failed(message) {
  say(message + " Hãy thử đổi đường phát hoặc chọn tập khác.");
  const episode = currentEpisode();
  if (isPlaybackAuthorized(data) && episode?.url) { $("external").hidden = false; $("external").href = episode.url; }
}
function applyQuality() {
  if (!hls) return;
  if (selectedQuality === "auto") hls.currentLevel = -1;
  else hls.currentLevel = Number(selectedQuality);
}
async function play() {
  if (!isPlaybackAuthorized(data)) { failed("Quyền phát chưa được xác minh, đã hết hạn hoặc chưa được cấp phép cho nội dung này."); return; }
  const episode = currentEpisode();
  if (!episode || typeof episode.url !== "string") { failed("Không có URL phát hợp lệ."); return; }
  let mediaUrl;
  try {
    mediaUrl = new URL(episode.url);
    if (mediaUrl.protocol !== "https:" || mediaUrl.username || mediaUrl.password) throw new Error("Chỉ cho phép media URL HTTPS không chứa thông tin đăng nhập.");
  } catch (error) { failed(error.message || "Media URL không hợp lệ."); return; }
  if (playNowButton) {
    playNowButton.hidden = false;
    playNowButton.disabled = false;
    playNowButton.textContent = "XEM NGAY ▶";
  }
  destroy();
  $("external").hidden = false;
  $("external").href = mediaUrl.href;
  say("Đang tải video trực tiếp từ CDN nguồn…");
  const isHls = String(episode.type || mediaUrl.pathname).toLowerCase().includes("hls") || /\.m3u8(?:$|\?)/i.test(mediaUrl.href);
  let ready = false;
  const markReady = () => {
    if (ready) return;
    ready = true;
    if (watchdog) { clearTimeout(watchdog); watchdog = null; }
    say("Video đã sẵn sàng. Nhấn Play trên trình phát.");
  };
  watchdog = setTimeout(() => {
    if (video.readyState < 2 || video.videoWidth === 0) failed("Quá 25 giây chưa nhận được khung hình.");
  }, 25000);
  video.onloadeddata = markReady;
  video.onplaying = () => {
    markReady();
    say("Đang phát · " + (video.videoWidth ? video.videoWidth + "×" + video.videoHeight : "đang nhận hình ảnh"));
  };
  video.onerror = () => failed("Trình duyệt không tải được video hoặc segment.");
  if (isHls && video.canPlayType("application/vnd.apple.mpegurl")) {
    video.src = mediaUrl.href;
    video.load();
    resetQuality("Tự động · HLS Safari");
    $("quality-note").textContent = "Safari iPhone sử dụng bộ giải mã HLS tích hợp và tự điều chỉnh chất lượng theo mạng. Không phải phiên bản Safari nào cũng cho chọn mức thủ công.";
  } else if (isHls) {
    let Hls;
    try { Hls = await loadHlsLibrary(); }
    catch (error) { failed(error.message || "Không thể tải HLS.js."); return; }
    if (!Hls.isSupported()) { failed("Thiết bị không hỗ trợ HLS/MSE."); return; }
    hls = new Hls({
      enableWorker: true,
      lowLatencyMode: false,
      startLevel: -1,
      capLevelToPlayerSize: true,
      capLevelOnFPSDrop: true,
      maxBufferLength: 24,
      maxMaxBufferLength: 48,
      maxBufferSize: 60 * 1000 * 1000,
      backBufferLength: 30,
      maxBufferHole: 0.15,
      abrBandWidthFactor: 0.92,
      abrBandWidthUpFactor: 0.72,
      manifestLoadingTimeOut: 20000,
      fragLoadingTimeOut: 25000
    });
    hls.loadSource(mediaUrl.href);
    hls.attachMedia(video);
    hls.on(Hls.Events.MANIFEST_PARSED, (_event, manifest) => {
      renderQualityLevels(manifest.levels || hls.levels);
      applyQuality();
      say("HLS Adaptive đã sẵn sàng · " + hls.levels.length + " mức chất lượng.");
    });
    hls.on(Hls.Events.LEVEL_SWITCHED, (_event, detail) => {
      const level = hls?.levels?.[detail.level];
      if (level) setResolution(level.width, level.height);
    });
    hls.on(Hls.Events.ERROR, (_event, detail) => {
      if (!detail.fatal) return;
      if (detail.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
      else failed("HLS lỗi: " + detail.details + ".");
    });
  } else {
    video.src = mediaUrl.href;
    video.load();
    resetQuality("Nguồn gốc · tự động");
    $("quality-note").textContent = "MP4 đơn luồng không có lựa chọn chất lượng thủ công. Player sẽ báo đúng độ phân giải nguồn, không giả lập 4K.";
  }
  video.addEventListener("loadedmetadata", () => setResolution(video.videoWidth, video.videoHeight), { once: true });
}
$("diagnostics").addEventListener("click", async () => {
  const button = $("diagnostics");
  if (!isPlaybackAuthorized(data)) { say("Không thể kiểm tra media: quyền phát chưa được xác minh."); return; }
  button.disabled = true;
  button.textContent = "ĐANG KIỂM TRA…";
  say("Đang kiểm tra MIME, CORS, HLS manifest và MP4 byte-range trên Preview…");
  try {
    const endpoint = PLAYBACK_API + "/api/playback/providers/" + encodeURIComponent(sourceId) +
      "/videos/" + encodeURIComponent(vodId) + "/diagnostics";
    const response = await fetch(endpoint, { cache: "no-store", headers: { Accept: "application/json" } });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || payload.code || ("HTTP " + response.status));
    const results = Array.isArray(payload.data?.results) ? payload.data.results : [];
    if (!results.length) { say("Nguồn đã qua quyền nhưng chưa trả URL HLS/MP4 hợp lệ để kiểm tra."); return; }
    const summary = results.map(item => {
      const checks = item.mediaType === "mp4"
        ? ["MIME " + (item.mimeOk ? "OK" : "LỖI"), "CORS " + (item.corsOk ? "OK" : "LỖI"), "Range " + (item.rangeSupported ? "206 OK" : "LỖI")]
        : ["MIME " + (item.mimeOk ? "OK" : "LỖI"), "CORS " + (item.corsOk ? "OK" : "LỖI"),
          "Manifest " + (item.manifestOk ? "OK" : "LỖI"), "Segment " + (item.firstResourceReachable ? "OK" : "LỖI")];
      return item.mediaType.toUpperCase() + ": " + (item.passed ? "ĐẠT" : "LỖI") + " · " + checks.join(" · ");
    });
    say("Kiểm tra Preview: " + payload.data.passed + "/" + payload.data.checked + " nguồn đạt. " + summary.join(" | "));
  } catch (error) { say("Không thể kiểm tra media: " + (error.message || "lỗi kết nối hoặc quyền truy cập.")); }
  finally { button.disabled = false; button.textContent = "KIỂM TRA HLS / MP4"; }
});

$("quality").addEventListener("change", () => {
  selectedQuality = $("quality").value;
  applyQuality();
  if (hls && selectedQuality !== "auto") say("Đã chọn " + $("quality").selectedOptions[0].textContent + ".");
});
$("line").addEventListener("change", () => { lineIndex = Number($("line").value) || 0; episodeIndex = 0; renderEpisodes(); play(); });
$("switch").addEventListener("click", () => { lineIndex = (lineIndex + 1) % data.lines.length; episodeIndex = 0; renderLines(); renderEpisodes(); play(); });
$("settings-toggle").addEventListener("click", () => setSettings($("player-settings").hidden));
$("settings-close").addEventListener("click", () => setSettings(false));
$("speed").addEventListener("change", () => { video.playbackRate = Number($("speed").value) || 1; });
$("fit").addEventListener("change", () => { video.style.objectFit = $("fit").value; });
for (const key of Object.keys(imageDefaults)) {
  $(key).addEventListener("input", (event) => {
    imageSettings[key] = Number(event.target.value);
    setImageFilter();
  });
}
$("reset-image").addEventListener("click", () => { Object.assign(imageSettings, imageDefaults); setImageFilter(); });
$("fullscreen").addEventListener("click", () => {
  if (video.webkitEnterFullscreen && /iPhone|iPod/i.test(navigator.userAgent)) video.webkitEnterFullscreen();
  else if (video.requestFullscreen) video.requestFullscreen().catch(() => say("Không thể mở toàn màn hình trên thiết bị này."));
});
$("pip").addEventListener("click", async () => {
  try {
    if (!document.pictureInPictureEnabled || !video.requestPictureInPicture) throw new Error("Thiết bị chưa hỗ trợ Hình trong hình.");
    await video.requestPictureInPicture();
  } catch (error) { say(error.message || "Không thể bật Hình trong hình."); }
});
setImageFilter();

const playNowButton = $("play-now");
playNowButton?.addEventListener("click", async () => {
  if (!isPlaybackAuthorized(data)) {
    say("Quyền phát chưa được duyệt cho video này.");
    return;
  }
  if (!video.currentSrc && !video.src) {
    say("Chưa có luồng video hợp lệ để phát.");
    return;
  }
  try {
    await video.play();
    say("Đang phát video.");
  } catch (error) {
    say("Safari chưa thể bắt đầu phát: " + (error.message || "hãy nhấn lại hoặc kiểm tra nguồn."));
  }
});
video.addEventListener("playing", () => { if (playNowButton) playNowButton.hidden = true; });
video.addEventListener("pause", () => {
  if (playNowButton && !video.ended && video.currentTime > 0) {
    playNowButton.hidden = false;
    playNowButton.disabled = false;
    playNowButton.textContent = "TIẾP TỤC ▶";
  }
});
video.addEventListener("ended", () => {
  if (playNowButton) {
    playNowButton.hidden = false;
    playNowButton.disabled = false;
    playNowButton.textContent = "PHÁT LẠI ▶";
  }
});

(async () => {
  video.pause();
  video.removeAttribute("src");
  video.preload = "none";
  video.load();
  if (!sourceId || !vodId) {
    title.textContent = "Chưa có nội dung";
    say("Chưa có video được chọn. Trình phát đang chờ nội dung có quyền phân phối đã xác minh.");
    $("line").hidden = true;
    $("switch").hidden = true;
    $("episodes").replaceChildren();
    $("diagnostics").disabled = true;
    $("external").hidden = true;
    return;
  }
  try {
    const apiBase = "https://clipviet-playback-api-preview.huynhthuongg2505-f9b.workers.dev";
    const response = await fetch(apiBase + "/api/playback/providers/" + encodeURIComponent(sourceId) + "/videos/" + encodeURIComponent(vodId), {
      cache: "no-store",
      headers: { Accept: "application/json" }
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || payload.code || ("Playback API HTTP " + response.status));
    data = payload.data || null;
    if (!data) throw new Error("Video không còn tồn tại trên nguồn AppleCMS.");
    if (!isPlaybackAuthorized(data)) { data = null; throw new Error("Nguồn hiện chỉ cung cấp metadata hoặc chưa có hồ sơ quyền phát còn hiệu lực. ClipViet đã khóa phát."); }
    data.lines = (Array.isArray(data.lines) ? data.lines : []).map((line) => ({
      ...line,
      name: line.name || line.lineName || "Nguồn phát",
      episodes: (Array.isArray(line.episodes) ? line.episodes : []).map((episode) => {
        let safeUrl = "";
        try {
          const parsed = new URL(String(episode.url || ""));
          if (parsed.protocol === "https:" && !parsed.username && !parsed.password) safeUrl = parsed.href;
        } catch {}
        return safeUrl ? { ...episode, url: safeUrl, name: episode.name || ("Tập " + (Number(episode.index) + 1)) } : null;
      }).filter(Boolean)
    }));
    data.lines = data.lines.filter((line) => line.episodes.length > 0);
    if (!data.lines.length) throw new Error("Không có đường phát HTTPS hợp lệ trong nội dung đã được cấp quyền.");
    $("diagnostics").disabled = false;
    title.textContent = data.title;
    $("meta").textContent = [data.sourceName, data.year, data.area, data.categoryName, data.duration].filter(Boolean).join(" · ");
    $("description").textContent = data.description || "";
    renderLines();
    renderEpisodes();
    play();
  } catch (error) {
    title.textContent = "Không tải được video";
    say(error.message);
  }
})();
window.addEventListener("pagehide", destroy);
