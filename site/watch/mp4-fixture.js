const video = document.getElementById("fixture-video");
const status = document.getElementById("status");
const resolution = document.getElementById("resolution");
const duration = document.getElementById("duration");
const ready = document.getElementById("ready");

function setStatus(message) { status.textContent = message; }
function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return "—";
  const minutes = Math.floor(seconds / 60);
  const rest = Math.floor(seconds % 60);
  return minutes + ":" + String(rest).padStart(2, "0");
}
video.addEventListener("loadedmetadata", () => {
  resolution.textContent = "Độ phân giải: " + video.videoWidth + "×" + video.videoHeight;
  duration.textContent = "Thời lượng: " + formatTime(video.duration);
  ready.textContent = "Trạng thái: metadata OK";
  setStatus("MP4 đã tải metadata. Nhấn Play để kiểm tra giải mã và phát thực tế.");
});
video.addEventListener("canplay", () => {
  ready.textContent = "Trạng thái: có thể phát";
  setStatus("Trình duyệt đã nhận đủ dữ liệu để bắt đầu phát MP4.");
});
video.addEventListener("playing", () => {
  ready.textContent = "Trạng thái: đang phát";
  setStatus("MP4 đang phát. Thử tua tiến/lùi và tạm dừng để kiểm tra seek.");
});
video.addEventListener("pause", () => {
  if (!video.ended) ready.textContent = "Trạng thái: tạm dừng";
});
video.addEventListener("ended", () => {
  ready.textContent = "Trạng thái: phát xong";
  setStatus("Phát hết fixture MP4 thành công.");
});
video.addEventListener("error", () => {
  const code = video.error?.code || 0;
  ready.textContent = "Trạng thái: lỗi " + code;
  setStatus("Không phát được MP4. Kiểm tra kết nối, MIME video/mp4, byte-range và khả năng giải mã của trình duyệt.");
});
