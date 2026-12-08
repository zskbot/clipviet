const $ = (id) => document.getElementById(id);
const form = $("direct-form");
const input = $("media-url");
const titleInput = $("media-title");
const typeInput = $("media-type");
const video = $("direct-video");
const status = $("direct-status");
const playButton = $("direct-play");
const saveCheckbox = $("save-source");
const savedList = $("saved-sources");
const STORAGE_KEY = "clipviet.direct.sources.v1";
const MAX_SAVED = 12;

let hls = null;
let currentUrl = "";
let currentType = "";
let recoveredMediaError = false;
let recoveredNetworkError = false;

function say(message) { status.textContent = message; }
function safeStorageRead() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(value) ? value.filter((item) => item && typeof item.url === "string") : [];
  } catch { return []; }
}
function safeStorageWrite(items) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_SAVED))); return true; }
  catch { say("Không thể lưu trên thiết bị. Kiểm tra dung lượng hoặc quyền lưu trữ của Safari."); return false; }
}
function renderSavedSources() {
  if (!savedList) return;
  const items = safeStorageRead();
  savedList.replaceChildren();
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "direct-note";
    empty.textContent = "Chưa có URL nào được lưu.";
    savedList.append(empty);
    return;
  }
  for (const item of items) {
    const row = document.createElement("div");
    row.className = "saved-source";
    const details = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = item.title || "Video đã lưu";
    const meta = document.createElement("small");
    meta.textContent = (item.type || "auto").toUpperCase() + " · " + new Date(item.savedAt || Date.now()).toLocaleString();
    details.append(name, meta);
    const actions = document.createElement("div");
    actions.style.display = "flex";
    actions.style.gap = "6px";
    const load = document.createElement("button");
    load.type = "button";
    load.textContent = "MỞ";
    load.addEventListener("click", () => {
      input.value = item.url;
      titleInput.value = item.title || "";
      typeInput.value = item.type || "auto";
      saveCheckbox.checked = false;
      try { loadDirect(parseMediaUrl(item.url), typeInput.value); }
      catch (error) { say(error.message); }
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "XÓA";
    remove.addEventListener("click", () => {
      safeStorageWrite(safeStorageRead().filter((entry) => entry.id !== item.id));
      renderSavedSources();
    });
    actions.append(load, remove);
    row.append(details, actions);
    savedList.append(row);
  }
}
function saveCurrentSource(url, type) {
  if (!saveCheckbox?.checked) return;
  const title = titleInput.value.trim() || url.pathname.split("/").filter(Boolean).pop() || "Video trực tiếp";
  const items = safeStorageRead().filter((item) => item.url !== url.href);
  items.unshift({ id: String(Date.now()) + Math.random().toString(36).slice(2, 7), url: url.href, title, type, savedAt: Date.now() });
  if (safeStorageWrite(items)) {
    renderSavedSources();
    say("Đã lưu URL trên thiết bị này. URL không được gửi lên ClipViet.");
  }
}
function stopCurrent() {
  if (hls) { hls.destroy(); hls = null; }
  video.pause();
  video.removeAttribute("src");
  video.load();
  currentUrl = "";
  currentType = "";
  recoveredMediaError = false;
  recoveredNetworkError = false;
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
function showPlayButton(label = "PHÁT VIDEO ▶") {
  playButton.hidden = false;
  playButton.textContent = label;
}
function describeHlsError(data) {
  const statusCode = data.response?.code || data.networkDetails?.status || 0;
  const detail = String(data.details || data.type || "unknown");
  const url = data.response?.url || data.context?.url || "";
  const target = /manifest/i.test(detail) ? "manifest HLS" : /frag|segment/i.test(detail) ? "segment video" : /level/i.test(detail) ? "playlist chất lượng" : "tài nguyên HLS";
  if (statusCode === 403 || statusCode === 401) return target + " bị máy chủ nguồn từ chối (HTTP " + statusCode + "). Kiểm tra quyền, token hoặc hotlink.";
  if (statusCode === 404) return target + " không tồn tại (HTTP 404). Kiểm tra URL manifest/segment.";
  if (statusCode === 0) return "Không nhận được phản hồi HTTP cho " + target + ". Có thể do CORS, mạng, DNS hoặc nguồn chặn trình duyệt; cần kiểm tra log máy chủ nguồn.";
  return target + " gặp lỗi" + (statusCode ? " HTTP " + statusCode : "") + " (" + detail + ")." + (url ? " Kiểm tra URL tài nguyên nguồn." : "");
}
function loadDirect(url, selectedType) {
  stopCurrent();
  currentUrl = url.href;
  const mediaType = detectType(url, selectedType);
  currentType = mediaType;
  const label = titleInput.value.trim() || url.pathname.split("/").filter(Boolean).pop() || "Video trực tiếp";
  document.title = label + " — ClipViet";
  say("Đang kết nối nguồn " + mediaType.toUpperCase() + "…");
  saveCurrentSource(url, mediaType);

  if (mediaType === "hls" && video.canPlayType("application/vnd.apple.mpegurl")) {
    video.src = url.href;
    video.load();
    say("Đã chọn HLS native của Safari. Trình duyệt sẽ báo metadata hoặc lỗi tải nguồn; chi tiết CORS có thể không được Safari tiết lộ.");
    showPlayButton();
    return;
  }
  if (mediaType === "hls" && window.Hls?.isSupported()) {
    hls = new window.Hls({
      enableWorker: true,
      lowLatencyMode: false,
      startLevel: -1,
      capLevelToPlayerSize: true,
      maxBufferLength: 24,
      maxMaxBufferLength: 48,
      backBufferLength: 30,
      manifestLoadingMaxRetry: 2,
      levelLoadingMaxRetry: 2,
      fragLoadingMaxRetry: 2
    });
    hls.on(window.Hls.Events.MEDIA_ATTACHED, () => hls.loadSource(url.href));
    hls.on(window.Hls.Events.MANIFEST_LOADING, () => say("Đang tải HLS manifest (.m3u8)…"));
    hls.on(window.Hls.Events.MANIFEST_PARSED, (_event, data) => {
      say("HLS manifest hợp lệ · " + (data.levels?.length || 0) + " mức chất lượng. Đang chờ segment đầu tiên.");
      showPlayButton();
    });
    hls.on(window.Hls.Events.LEVEL_LOADED, (_event, data) => {
      say("Đã tải playlist HLS" + (data.details?.live ? " · LIVE" : "") + ". Đang chuẩn bị segment.");
    });
    hls.on(window.Hls.Events.FRAG_LOADED, (_event, data) => {
      say("Đã tải segment HLS thành công" + (data.frag?.sn != null ? " · segment #" + data.frag.sn : "") + ". Nhấn Play nếu video chưa tự chạy.");
      showPlayButton();
    });
    hls.on(window.Hls.Events.ERROR, (_event, data) => {
      if (!data.fatal) {
        if (data.details === window.Hls.ErrorDetails?.BUFFER_STALLED_ERROR) say("Buffer đang chờ dữ liệu từ nguồn HLS…");
        return;
      }
      const message = describeHlsError(data);
      if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && hls && !recoveredNetworkError) {
        recoveredNetworkError = true;
        say(message + " Đang thử tải lại luồng một lần…");
        hls.startLoad();
        return;
      }
      if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && hls && !recoveredMediaError) {
        recoveredMediaError = true;
        say(message + " Đang thử khôi phục bộ giải mã media…");
        hls.recoverMediaError();
        return;
      }
      say(message + " Không thể tự khôi phục luồng này.");
      showPlayButton("THỬ PHÁT LẠI ▶");
    });
    hls.attachMedia(video);
    return;
  }
  if (mediaType === "hls") {
    say("Thiết bị không hỗ trợ HLS native hoặc Media Source Extensions. Hãy mở bằng Safari iPhone hoặc dùng MP4/WebM.");
    return;
  }
  video.src = url.href;
  video.load();
  say(mediaType.toUpperCase() + " đã được gắn trực tiếp vào player. Nhấn Phát.");
  showPlayButton();
}
form.addEventListener("submit", (event) => {
  event.preventDefault();
  try { loadDirect(parseMediaUrl(input.value), typeInput.value); }
  catch (error) { stopCurrent(); say(error.message); }
});
playButton.addEventListener("click", async () => {
  if (!currentUrl) return;
  try {
    await video.play();
    playButton.hidden = true;
    say("Đang phát video trực tiếp từ nguồn.");
  } catch (error) {
    say("Chưa thể phát: " + (error.message || "hãy nhấn Play trên video hoặc kiểm tra quyền nguồn/CORS."));
  }
});
video.addEventListener("playing", () => {
  playButton.hidden = true;
  say("Đang phát " + currentType.toUpperCase() + " trực tiếp · " + (video.videoWidth ? video.videoWidth + "×" + video.videoHeight : "đang nhận hình ảnh"));
});
video.addEventListener("loadedmetadata", () => {
  const resolution = video.videoWidth && video.videoHeight ? " · " + video.videoWidth + "×" + video.videoHeight : "";
  say("Nguồn đã tải metadata" + resolution + ". Nhấn Play để xem.");
  showPlayButton();
});
video.addEventListener("error", () => {
  if (!currentUrl) return;
  const err = video.error;
  const messages = {
    1: "Tải media đã bị hủy.",
    2: "Lỗi mạng khi tải media. Kiểm tra kết nối hoặc máy chủ nguồn.",
    3: "Trình duyệt không giải mã được media. Kiểm tra codec/container.",
    4: "Định dạng hoặc URL media không được hỗ trợ, hoặc máy chủ nguồn từ chối truy cập."
  };
  say("Lỗi video: " + (messages[err?.code] || "Không tải được media.") + " Safari có thể không cung cấp HTTP/CORS chi tiết.");
  showPlayButton("THỬ LẠI ▶");
});
video.addEventListener("waiting", () => { if (currentUrl) say("Đang đệm dữ liệu từ nguồn…"); });
video.addEventListener("stalled", () => { if (currentUrl) say("Nguồn tạm ngừng gửi dữ liệu. Kiểm tra mạng hoặc segment."); });
video.addEventListener("ended", () => { if (currentUrl) showPlayButton("PHÁT LẠI ▶"); });
$("clear-url").addEventListener("click", () => {
  stopCurrent();
  form.reset();
  say("Đã xóa URL. Chưa có video.");
});
$("open-source").addEventListener("click", () => { location.href = "./source.html"; });
window.addEventListener("pagehide", stopCurrent);
renderSavedSources();
