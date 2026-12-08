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
const batchInput = $("batch-urls");
const batchType = $("batch-type");
const batchConfirm = $("batch-confirm");
const batchTerminal = $("batch-terminal");
const batchProgress = $("batch-progress");
const batchProgressLabel = $("batch-progress-label");
const batchProgressValue = $("batch-progress-value");
const batchCount = $("batch-count");
const batchResult = $("batch-result");
const batchHistoryList = $("batch-history");
const sharedLibraryList = $("shared-library");
const sharedPlaybackList = $("shared-playback-history");
let currentVideoId = "";
let playbackState = "";
let pendingPlaybackEvents = [];
async function libraryRequest(payload) {
  const response = await fetch("/api/library", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), credentials: "same-origin" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(data.error || ("HTTP " + response.status));
  return data;
}
async function importToSharedLibrary(items) { return libraryRequest({ action: "import", items }); }
async function recordSharedPlayback(eventName, extra = {}) {
  if (!currentVideoId) { pendingPlaybackEvents.push({ eventName, extra }); return; }
  try { await libraryRequest({ action: "history", event: { videoId: currentVideoId, event: eventName, player: currentType === "hls" ? (window.Hls?.isSupported() ? "hls-js" : "native-hls") : "html5", ...extra }}); }
  catch (error) { if (eventName === "playing" || eventName === "error") say("Video đang chạy nhưng chưa đồng bộ được lịch sử: " + error.message); }
}
function renderSharedItems(container, items, emptyText, history = false) {
  if (!container) return;
  container.replaceChildren();
  if (!items?.length) { const p = document.createElement("p"); p.className = "direct-note"; p.textContent = emptyText; container.append(p); return; }
  for (const item of items.slice(0, 30)) {
    const row = document.createElement("div"); row.className = "saved-source";
    const details = document.createElement("div");
    const name = document.createElement("strong"); name.textContent = history ? (item.event || "Playback") + " · " + item.videoId : (item.title || "Video");
    const meta = document.createElement("small"); meta.textContent = history ? new Date(item.occurredAt || Date.now()).toLocaleString() + " · " + (item.result || "pending") : (item.mediaType || "unknown").toUpperCase() + " · " + item.host;
    details.append(name, meta);
    if (!history && item.url) { const open = document.createElement("button"); open.type = "button"; open.textContent = "MỞ"; open.addEventListener("click", () => { input.value = item.url; titleInput.value = item.title || ""; typeInput.value = item.mediaType === "hls" ? "hls" : item.mediaType === "webm" ? "webm" : item.mediaType === "mp4" ? "mp4" : "auto"; form.requestSubmit(); }); row.append(details, open); }
    else row.append(details);
    container.append(row);
  }
}
async function refreshSharedLibrary() {
  try {
    const [cr, hr] = await Promise.all([fetch("/api/library", { cache: "no-store" }), fetch("/api/library?view=history", { cache: "no-store" })]);
    const catalog = await cr.json(); const history = await hr.json();
    if (!cr.ok || !catalog.ok) throw new Error(catalog.error || "Không tải được thư viện.");
    renderSharedItems(sharedLibraryList, catalog.items, "Thư viện chung chưa có video.");
    if (hr.ok && history.ok) renderSharedItems(sharedPlaybackList, history.items, "Chưa có sự kiện phát nào.", true);
  } catch (error) { renderSharedItems(sharedLibraryList, [], "Thư viện chung chưa kết nối: " + error.message); }
}

const STORAGE_KEY = "clipviet.direct.sources.v1";
const MAX_SAVED = 500;
const HISTORY_KEY = "clipviet.direct.import-history.v1";
const MAX_HISTORY = 500;
let batchRunning = false;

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
    load.addEventListener("click", () => openSavedItem(item));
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

function terminal(message, kind = "") {
  if (!batchTerminal) return;
  const line = document.createElement("div");
  if (kind) line.className = kind;
  line.textContent = message;
  batchTerminal.append(line);
  batchTerminal.scrollTop = batchTerminal.scrollHeight;
}
function readBatchHistory() {
  try {
    const value = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(value) ? value.filter((item) => item && typeof item.url === "string") : [];
  } catch { return []; }
}
function writeBatchHistory(items) {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, MAX_HISTORY))); return true; }
  catch { terminal("Không thể ghi lịch sử: bộ nhớ trình duyệt có thể đã đầy.", "error"); return false; }
}
function openSavedItem(item) {
  input.value = item.url;
  titleInput.value = item.title || "";
  typeInput.value = item.type || "auto";
  if (saveCheckbox) saveCheckbox.checked = false;
  try { loadDirect(parseMediaUrl(item.url), typeInput.value); }
  catch (error) { say(error.message); }
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function renderBatchHistory() {
  if (!batchHistoryList) return;
  const items = readBatchHistory().slice(0, 30);
  batchHistoryList.replaceChildren();
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "direct-note";
    empty.textContent = "Chưa có lịch sử nhập thành công.";
    batchHistoryList.append(empty);
    return;
  }
  for (const item of items) {
    const row = document.createElement("div");
    row.className = "saved-source";
    const details = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = item.title || "Video đã nhập";
    const url = document.createElement("small");
    url.textContent = item.url;
    const meta = document.createElement("small");
    meta.textContent = (item.type || "auto").toUpperCase() + " · " + new Date(item.importedAt || Date.now()).toLocaleString();
    details.append(name, url, meta);
    const open = document.createElement("button");
    open.type = "button";
    open.textContent = "MỞ";
    open.addEventListener("click", () => openSavedItem(item));
    row.append(details, open);
    batchHistoryList.append(row);
  }
}
function extractMarkdownEntries(source) {
  const entries = [];
  const lines = String(source || "").split(/\r?\n/);
  for (const original of lines) {
    const line = original.trim();
    if (!line || /^\s*#/.test(line)) continue;
    const markdown = [...line.matchAll(/\[([^\]]+)\]\(([a-z][a-z0-9+.-]*:\/\/[^)\s]+)\)/gi)];
    if (markdown.length) {
      for (const match of markdown) entries.push({ title: match[1].trim(), rawUrl: match[2] });
      continue;
    }
    const angle = line.match(/^<?([a-z][a-z0-9+.-]*:\/\/[^\s>]+)>?$/i);
    if (angle) { entries.push({ title: "", rawUrl: angle[1] }); continue; }
    const matches = line.match(/[a-z][a-z0-9+.-]*:\/\/[^\s<>)\]]+/gi) || [];
    for (const match of matches) {
      const rawUrl = match.replace(/[.,;!?]+$/, "");
      if (rawUrl) entries.push({ title: "", rawUrl });
    }
  }
  const seen = new Set();
  return entries.filter((item) => {
    const key = item.rawUrl.trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function inferBatchType(url, selected) {
  if (selected !== "auto") return selected;
  const path = url.pathname.toLowerCase();
  if (path.endsWith(".m3u8")) return "hls";
  if (path.endsWith(".webm")) return "webm";
  return "mp4";
}
async function importBatch() {
  if (batchRunning) return;
  const entries = extractMarkdownEntries(batchInput.value);
  batchCount.textContent = entries.length + " / 100 URL";
  if (!entries.length) {
    batchResult.textContent = "Không tìm thấy URL HTTPS trong nội dung Markdown.";
    terminal("[error] No URLs found.", "error");
    return;
  }
  if (entries.length > 100) {
    batchResult.textContent = "Có " + entries.length + " URL. Giới hạn là 100 URL mỗi lượt; hãy chia thành nhiều lượt.";
    terminal("[error] Batch rejected: " + entries.length + " URLs; maximum is 100.", "error");
    return;
  }
  batchRunning = true;
  batchConfirm.disabled = true;
  batchConfirm.textContent = "ĐANG NHẬP…";
  batchTerminal.replaceChildren();
  batchProgress.max = entries.length;
  batchProgress.value = 0;
  batchProgressLabel.textContent = "ĐANG XỬ LÝ";
  batchProgressValue.textContent = "0%";
  batchResult.textContent = "Đang phân tích " + entries.length + " URL…";
  terminal("[ClipViet] Markdown batch import started.");
  terminal("[system] " + entries.length + " candidate URL(s) queued.");
  const accepted = [];
  const failed = [];
  const batchId = "batch-" + Date.now();
  const existing = safeStorageRead();
  const history = readBatchHistory();
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    try {
      const url = parseMediaUrl(entry.rawUrl);
      const type = inferBatchType(url, batchType.value);
      let leaf = url.pathname.split("/").filter(Boolean).pop() || "Video trực tiếp";
      try { leaf = decodeURIComponent(leaf); } catch {}
      const title = entry.title || leaf;
      const item = { id: batchId + "-" + index, url: url.href, title, type, savedAt: Date.now(), importedAt: Date.now(), batchId };
      accepted.push(item);
      history.unshift({ id: item.id, url: item.url, title: item.title, type, importedAt: item.importedAt, batchId });
      terminal("[" + String(index + 1).padStart(3, "0") + "/" + String(entries.length).padStart(3, "0") + "] OK  " + type.toUpperCase() + "  " + url.href, "ok");
    } catch (error) {
      failed.push({ entry, error: error.message });
      terminal("[" + String(index + 1).padStart(3, "0") + "/" + String(entries.length).padStart(3, "0") + "] ERR " + error.message + " · " + entry.rawUrl, "error");
    }
    batchProgress.value = index + 1;
    batchProgressValue.textContent = Math.round(((index + 1) / entries.length) * 100) + "%";
    await new Promise((resolve) => setTimeout(resolve, 18));
  }
  let sharedSaved = 0;
  if (accepted.length) {
    try {
      const result = await importToSharedLibrary(accepted.map(item => ({ url: item.url, title: item.title, type: item.type })));
      sharedSaved = result.saved || 0;
      terminal("[D1] Shared library write: " + result.storage + " · saved " + sharedSaved + " · duplicates " + result.duplicates, "ok");
      refreshSharedLibrary();
    } catch (error) { terminal("[D1:error] Shared library write failed: " + error.message, "error"); }
  }
  let persisted = 0;
  if (accepted.length) {
    const merged = [...accepted, ...existing.filter((old) => !accepted.some((item) => item.url === old.url))];
    if (safeStorageWrite(merged)) {
      persisted = accepted.length;
      if (writeBatchHistory(history)) {
        renderSavedSources();
        renderBatchHistory();
refreshSharedLibrary();
      } else {
        terminal("[warn] URL list saved, but import history could not be written.", "warn");
      }
    } else {
      terminal("[error] Local save failed; these URLs are not counted as successful imports.", "error");
    }
  }
  batchProgressLabel.textContent = "HOÀN TẤT";
  batchResult.textContent = "Lưu cục bộ " + persisted + "/" + entries.length + " · lưu thư viện chung " + sharedSaved + "/" + accepted.length + " · URL lỗi " + failed.length + ". Khả năng phát chưa được xác nhận.";
  terminal("[done] Saved locally: " + persisted + " · invalid: " + failed.length + " · save failed: " + (accepted.length - persisted) + ".", persisted ? "ok" : "warn");
  terminal("[note] Import success means HTTPS URL validation + local save, not playback verification.", "warn");
  batchRunning = false;
  batchConfirm.disabled = false;
  batchConfirm.textContent = "XÁC NHẬN & NHẬP ▶";
}

function stopCurrent() {
  if (activeEmbed) { activeEmbed.remove(); activeEmbed = null; }
  video.hidden = false;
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
  currentVideoId = ""; playbackState = ""; pendingPlaybackEvents = [];
  importToSharedLibrary([{ url: url.href, title: titleInput.value.trim(), type: mediaType }])
    .then(result => {
      currentVideoId = result.videoIds?.[0] || "";
      const queued = pendingPlaybackEvents.splice(0);
      for (const item of queued) recordSharedPlayback(item.eventName, item.extra);
      say("Đã ghi URL vào thư viện chung. " + mediaType.toUpperCase() + " sẵn sàng phát.");
      refreshSharedLibrary();
    })
    .catch(error => { pendingPlaybackEvents = []; say("URL đã nạp vào player nhưng CHƯA lưu thư viện chung: " + error.message); });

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
let activeEmbed = null;
async function resolvePageUrl(raw) {
  const response = await fetch("/api/resolve", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ url: raw }) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(data.error || ("Không phân tích được URL (HTTP " + response.status + ")."));
  return data;
}
function showResolvedCandidates(result) {
  let panel = $("resolved-candidates");
  if (!panel) {
    panel = document.createElement("section");
    panel.id = "resolved-candidates";
    panel.className = "direct-panel";
    panel.setAttribute("aria-live", "polite");
    const frame = video.parentElement;
    frame.parentElement.insertBefore(panel, frame);
  }
  panel.replaceChildren();
  const heading = document.createElement("strong");
  heading.textContent = "TÌM THẤY " + result.candidates.length + " VIDEO / PLAYER · " + (result.title || "NGUỒN");
  panel.append(heading);
  for (const candidate of result.candidates) {
    const row = document.createElement("div");
    row.className = "saved-source";
    const info = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = candidate.title || "Video";
    const meta = document.createElement("small");
    meta.textContent = candidate.kind === "embed" ? "PLAYER NHÚNG · " + new URL(candidate.url).hostname : candidate.mediaType.toUpperCase() + " · " + new URL(candidate.url).hostname;
    info.append(name, meta);
    const open = document.createElement("button");
    open.type = "button";
    open.textContent = "PHÁT";
    open.addEventListener("click", () => {
      titleInput.value = candidate.title || result.title || "";
      if (candidate.kind === "embed") loadEmbeddedPlayer(candidate.url, result.pageUrl, candidate.title);
      else loadDirect(parseMediaUrl(candidate.url), candidate.mediaType === "unknown" ? "auto" : candidate.mediaType);
    });
    row.append(info, open);
    panel.append(row);
  }
}
function loadEmbeddedPlayer(embedUrl, sourcePage, title) {
  stopCurrent();
  activeEmbed = document.createElement("iframe");
  activeEmbed.src = embedUrl;
  activeEmbed.title = title || "Video nhúng";
  activeEmbed.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
  activeEmbed.allowFullscreen = true;
  activeEmbed.referrerPolicy = "strict-origin-when-cross-origin";
  activeEmbed.loading = "eager";
  activeEmbed.style.cssText = "width:100%;height:100%;min-height:240px;border:0;background:#000";
  video.hidden = true;
  video.parentElement.append(activeEmbed);
  currentUrl = sourcePage;
  currentType = "embed";
  currentVideoId = "";
  say("Đã mở player nhúng trong khung ClipViet. Nếu nguồn cấm iframe, trình duyệt sẽ không thể hiển thị.");
  showPlayButton("PLAYER NHÚNG");
  playButton.hidden = true;
  importToSharedLibrary([{ url: sourcePage, title: title || "Trang video", type: "unknown" }])
    .then(result => { currentVideoId = result.videoIds?.[0] || ""; refreshSharedLibrary(); })
    .catch(error => say("Player nhúng đã mở nhưng chưa lưu được nguồn: " + error.message));
}
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const raw = input.value.trim();
  if (!raw) { say("Dán URL trang hoặc URL video trước."); return; }
  stopCurrent();
  const candidate = (() => { try { return new URL(raw); } catch { return null; } })();
  if (!candidate || candidate.protocol !== "https:") { say("Chỉ hỗ trợ URL HTTPS."); return; }
  const direct = /\\.(m3u8|mp4|m4v|webm)(?:$|[?#])/i.test(candidate.pathname);
  if (direct) {
    try { loadDirect(parseMediaUrl(raw), typeInput.value); }
    catch (error) { say(error.message); }
    return;
  }
  say("Đang phân tích trang nguồn và tìm video nhúng…");
  try {
    const result = await resolvePageUrl(raw);
    if (!result.candidates?.length) { showResolvedCandidates(result); say(result.note || "Không tìm thấy video công khai trong trang này."); return; }
    showResolvedCandidates(result);
    say("Đã tìm thấy " + result.candidates.length + " nguồn video. Chọn PHÁT để mở trong khung player mặc định.");
    if (result.candidates.length === 1) {
      const item = result.candidates[0];
      if (item.kind === "embed") loadEmbeddedPlayer(item.url, result.pageUrl, item.title);
      else loadDirect(parseMediaUrl(item.url), item.mediaType === "unknown" ? typeInput.value : item.mediaType);
    }
  } catch (error) { say("Không phân tích được trang: " + error.message); }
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
video.addEventListener("play", () => { playbackState = "play_requested"; recordSharedPlayback("play_requested"); });
video.addEventListener("playing", () => {
  playbackState = "playing"; recordSharedPlayback("playing");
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
  recordSharedPlayback("error", { errorCode: String(video.error?.code || "media_error") });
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
video.addEventListener("pause", () => { if (currentUrl && !video.ended) { playbackState = "paused"; recordSharedPlayback("paused"); } });
video.addEventListener("ended", () => { if (currentUrl) { playbackState = "ended"; recordSharedPlayback("ended"); showPlayButton("PHÁT LẠI ▶"); } });
$("clear-url").addEventListener("click", () => {
  stopCurrent();
  form.reset();
  say("Đã xóa URL. Chưa có video.");
});
$("open-source").addEventListener("click", () => { location.href = "./source.html"; });
window.addEventListener("pagehide", stopCurrent);
renderSavedSources();

if (batchInput) {
  batchInput.addEventListener("input", () => {
    const count = extractMarkdownEntries(batchInput.value).length;
    batchCount.textContent = count + " / 100 URL";
    batchCount.style.color = count > 100 ? "#ff8585" : "#eee";
  });
  batchConfirm.addEventListener("click", importBatch);
  $("refresh-shared-library")?.addEventListener("click", refreshSharedLibrary);
  $("batch-clear").addEventListener("click", () => {
    if (batchRunning) return;
    batchInput.value = "";
    batchCount.textContent = "0 / 100 URL";
    batchResult.textContent = "Đã xóa nội dung nhập.";
    batchProgress.value = 0;
    batchProgressValue.textContent = "0%";
    batchProgressLabel.textContent = "SẴN SÀNG";
    batchTerminal.replaceChildren();
    terminal("[system] Input cleared.");
  });
}
renderBatchHistory();
refreshSharedLibrary();
