const $ = (id) => document.getElementById(id);
const form = $("direct-form");
const input = $("media-url");
const titleInput = $("media-title");
const typeInput = $("media-type");
const video = $("direct-video");
const status = $("direct-status");
const playButton = $("direct-play");
let hls = null;
let currentUrl = "";

function say(message) { status.textContent = message; }
function stopCurrent() {
  if (hls) { hls.destroy(); hls = null; }
  video.pause();
  video.removeAttribute("src");
  video.load();
  currentUrl = "";
  playButton.hidden = true;
}
function parseMediaUrl(raw) {
  let url;
  try { url = new URL(String(raw || "").trim()); }
  catch { throw new Error("URL không hợp lệ. Hãy dán link media đầy đủ."); }
  if (url.protocol !== "https:") throw new Error("Chỉ nhận URL HTTPS.");
  if (url.username || url.password) throw new Error("Không nhập URL chứa username/password.");
  if (url.href.length > 4096) throw new Error("URL quá dài.");
  return url;
}
function detectType(url, selected) {
  if (selected !== "auto") return selected;
  const path = url.pathname.toLowerCase();
  if (path.endsWith(".m3u8")) return "hls";
  if (path.endsWith(".webm")) return "webm";
  return "mp4";
}
function showPlayButton() {
  playButton.hidden = false;
  playButton.textContent = "PHÁT VIDEO ▶";
}
function loadDirect(url, type) {
  stopCurrent();
  currentUrl = url.href;
  const mediaType = detectType(url, type);
  const label = titleInput.value.trim() || url.pathname.split("/").filter(Boolean).pop() || "Video trực tiếp";
  document.title = label + " — ClipViet";
  say("Đang kết nối nguồn " + mediaType.toUpperCase() + "…");
  if (mediaType === "hls" && video.canPlayType("application/vnd.apple.mpegurl")) {
    video.src = url.href;
    video.load();
    say("Đã gắn HLS native. Nhấn Phát nếu Safari chưa tự bắt đầu.");
    showPlayButton();
  } else if (mediaType === "hls" && window.Hls?.isSupported()) {
    hls = new Hls({
      enableWorker: true,
      lowLatencyMode: false,
      startLevel: -1,
      capLevelToPlayerSize: true,
      maxBufferLength: 24,
      maxMaxBufferLength: 48,
      backBufferLength: 30
    });
    hls.on(Hls.Events.MEDIA_ATTACHED, () => hls.loadSource(url.href));
    hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
      say("HLS manifest đã tải · " + (data.levels?.length || 0) + " mức chất lượng. Nhấn Phát.");
      showPlayButton();
    });
    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (!data.fatal) return;
      say("HLS lỗi: " + data.details + ". Kiểm tra CORS, token và URL segment ở máy chủ nguồn.");
      showPlayButton();
    });
    hls.attachMedia(video);
  } else if (mediaType === "hls") {
    say("Thiết bị không hỗ trợ HLS. Mở bằng Safari hoặc chọn nguồn MP4/WebM nếu có.");
    return;
  } else {
    video.src = url.href;
    video.load();
    say(mediaType.toUpperCase() + " đã được gắn trực tiếp vào player. Nhấn Phát.");
    showPlayButton();
  }
}
form.addEventListener("submit", (event) => {
  event.preventDefault();
  try {
    const url = parseMediaUrl(input.value);
    loadDirect(url, typeInput.value);
  } catch (error) {
    stopCurrent();
    say(error.message);
  }
});
playButton.addEventListener("click", async () => {
  if (!currentUrl) return;
  try {
    await video.play();
    playButton.hidden = true;
    say("Đang phát video trực tiếp từ nguồn.");
  } catch (error) {
    say("Chưa thể phát: " + (error.message || "hãy nhấn Play trên video hoặc kiểm tra CORS/nguồn."));
  }
});
video.addEventListener("playing", () => {
  playButton.hidden = true;
  say("Đang phát · " + (video.videoWidth ? video.videoWidth + "×" + video.videoHeight : "đang nhận hình ảnh"));
});
video.addEventListener("loadedmetadata", () => {
  const resolution = video.videoWidth && video.videoHeight ? " · " + video.videoWidth + "×" + video.videoHeight : "";
  say("Nguồn đã tải metadata" + resolution + ". Nhấn Play để xem.");
  showPlayButton();
});
video.addEventListener("error", () => {
  if (currentUrl) say("Trình duyệt không tải được media. Kiểm tra URL trực tiếp, token, CORS, hotlink và định dạng.");
  showPlayButton();
});
video.addEventListener("pause", () => {
  if (currentUrl && !video.ended) showPlayButton();
});
video.addEventListener("ended", () => {
  if (currentUrl) { showPlayButton(); playButton.textContent = "PHÁT LẠI ▶"; }
});
$("clear-url").addEventListener("click", () => {
  stopCurrent();
  form.reset();
  say("Đã xóa URL. Chưa có video.");
});
$("open-source").addEventListener("click", () => { location.href = "./source.html"; });
window.addEventListener("pagehide", stopCurrent);
