/**
 * AppleCMS V10 provider adapter.
 * Network access is opt-in and requires an explicit metadata rights grant.
 * Playlist parsing is pure and may be exercised with sanitized fixtures.
 */
export class ProviderError extends Error {
  constructor(providerId, message, cause) {
    super(message, { cause });
    this.name = "ProviderError";
    this.providerId = providerId;
  }
}
const asNumber = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const asString = (value) => value == null ? "" : String(value);
export function mapCategory(raw) {
  return { id: asNumber(raw?.type_id), parentId: asNumber(raw?.type_pid), name: asString(raw?.type_name).trim() };
}
export function leafCategories(rawCategories = []) {
  const categories = rawCategories.map(mapCategory).filter((item) => item.id && item.name);
  const parentIds = new Set(categories.map((item) => item.parentId).filter(Boolean));
  return categories.filter((item) => !parentIds.has(item.id));
}
export function mapVideo(raw, providerId) {
  const id = asString(raw?.vod_id).trim();
  return {
    uid: providerId + ":" + id, sourceId: providerId, id,
    title: asString(raw?.vod_name).trim(),
    categoryId: asNumber(raw?.type_id), parentCategoryId: asNumber(raw?.type_id_1),
    categoryName: asString(raw?.type_name), poster: asString(raw?.vod_pic),
    posterThumb: asString(raw?.vod_pic_thumb), posterSlide: asString(raw?.vod_pic_slide),
    year: asString(raw?.vod_year), area: asString(raw?.vod_area), language: asString(raw?.vod_lang),
    remarks: asString(raw?.vod_remarks), duration: asString(raw?.vod_duration),
    actors: asString(raw?.vod_actor), director: asString(raw?.vod_director),
    description: asString(raw?.vod_content) || asString(raw?.vod_blurb),
    publishedAt: asString(raw?.vod_pubdate), updatedAt: asString(raw?.vod_time),
    views: asNumber(raw?.vod_hits), score: asString(raw?.vod_score),
  };
}
/** Parse AppleCMS lines without making a request or granting playback rights. */
export function parsePlayUrls(raw, playFrom = "") {
  if (!asString(raw)) return [];
  const names = asString(playFrom).split("$$$");
  return asString(raw).split("$$$").map((line, lineIndex) => ({
    lineName: names[lineIndex] || "Line " + (lineIndex + 1),
    episodes: line.split("#").filter(Boolean).map((segment, episodeIndex) => {
      const urlStart = segment.search(/https?:\/\//i);
      const separator = urlStart >= 0 ? segment.lastIndexOf("$", urlStart) : segment.lastIndexOf("$");
      const name = separator >= 0 ? segment.slice(0, separator) : "";
      const url = separator >= 0 ? segment.slice(separator + 1) : segment;
      return { index: episodeIndex, name: name || "Episode " + (episodeIndex + 1), url };
    }).filter((episode) => episode.url),
  }));
}
function assertMetadataRights(config) {
  const status = config.rights?.status;
  if (config.quarantined === true || config.rights?.metadataApproved !== true ||
      !["METADATA_ONLY", "PLAYBACK_APPROVED"].includes(status)) {
    throw new ProviderError(config.id, "Provider is quarantined: metadata rights have not been approved.");
  }
}
function assertPlaybackRights(config, videoRights) {
  assertMetadataRights(config);
  const expiry = Date.parse(videoRights?.expiresAt || "");
  const uses = Array.isArray(videoRights?.permittedUses) ? videoRights.permittedUses : [];
  if (config.rights?.status !== "PLAYBACK_APPROVED" || config.rights?.playbackApproved !== true ||
      videoRights?.approved !== true || videoRights?.playbackMode !== "owner_hosted_stream" ||
      !uses.includes("owner_hosted_stream") ||
      !Number.isFinite(expiry) || expiry <= Date.now() ||
      !Array.isArray(videoRights?.territories) ||
      !(videoRights.territories.includes("GLOBAL") || videoRights.territories.includes("VN"))) {
    throw new ProviderError(config.id, "Playback is blocked: provider and per-video stream rights are not approved.");
  }
}
export function createAppleCmsProvider(config, fetchImpl = fetch) {
  if (!config?.id) throw new TypeError("Provider id is required.");
  const baseUrl = config.baseUrl || "";
  const request = async (params) => {
    assertMetadataRights(config);
    if (!baseUrl) throw new ProviderError(config.id, "Provider base URL is not configured.");
    let url;
    try {
      url = new URL(baseUrl);
      if (url.protocol !== "https:" || url.username || url.password) throw new Error("Provider base URL must be HTTPS without credentials.");
    } catch (error) {
      throw new ProviderError(config.id, "Invalid provider base URL.", error);
    }
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
    }
    let lastError;
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), config.timeoutMs || 15000);
      try {
        const response = await fetchImpl(url, {
          method: "GET",
          headers: { Accept: "application/json", "User-Agent": "ClipViet-AppleCMS-Adapter/1.0" },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("HTTP " + response.status);
        const payload = await response.json();
        if (payload?.code !== 1) throw new Error("AppleCMS response code is not 1");
        return payload;
      } catch (error) {
        lastError = error;
        if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 500));
      } finally {
        clearTimeout(timeout);
      }
    }
    throw new ProviderError(config.id, "Upstream request failed after one retry: " + (lastError?.message || "unknown error"), lastError);
  };
  return Object.freeze({
    id: config.id,
    async getCategories() {
      const payload = await request({ ac: "list" });
      return leafCategories(payload.class || []);
    },
    async list({ page = 1, categoryId, keyword } = {}) {
      const safePage = Math.max(1, Math.floor(asNumber(page, 1)));
      const payload = await request({ ac: "detail", pg: safePage, t: categoryId, wd: keyword });
      const items = (Array.isArray(payload.list) ? payload.list : []).map((item) => mapVideo(item, config.id));
      return {
        items, page: asNumber(payload.page, safePage), pageCount: asNumber(payload.pagecount),
        total: asNumber(payload.total), limit: asNumber(payload.limit, items.length),
      };
    },
    async search(keyword, options = {}) { return this.list({ ...options, keyword }); },
    async getById(id) {
      const payload = await request({ ac: "detail", ids: asString(id) });
      const raw = Array.isArray(payload.list) ? payload.list[0] : null;
      return raw ? mapVideo(raw, config.id) : null;
    },
    async getPlayback(id, videoRights) {
      assertPlaybackRights(config, videoRights);
      const allowedHosts = new Set((videoRights.mediaHosts || []).map((host) => String(host).toLowerCase()));
      if (!allowedHosts.size) throw new ProviderError(config.id, "Playback is blocked: per-video media host allowlist is missing.");
      const payload = await request({ ac: "detail", ids: asString(id) });
      const raw = Array.isArray(payload.list) ? payload.list[0] : null;
      if (!raw || asString(raw.vod_id) !== asString(id)) return null;
      return parsePlayUrls(raw.vod_play_url, raw.vod_play_from).map((line) => ({
        ...line,
        episodes: line.episodes.filter((episode) => {
          try {
            const media = new URL(episode.url);
            return media.protocol === "https:" && allowedHosts.has(media.hostname.toLowerCase());
          } catch { return false; }
        }),
      })).filter((line) => line.episodes.length);
    },
  });
}
export const APPLECMS_QUARANTINE = Object.freeze([
  Object.freeze({ id: "souavzy", label: "Candidate main", envKey: "APPLECMS_SOUAVZY_URL", quarantined: true, rights: Object.freeze({ status: "PENDING_RIGHTS", metadataApproved: false, playbackApproved: false }) }),
  Object.freeze({ id: "apiyutu", label: "Candidate backup 1", envKey: "APPLECMS_APIYUTU_URL", quarantined: true, rights: Object.freeze({ status: "PENDING_RIGHTS", metadataApproved: false, playbackApproved: false }) }),
  Object.freeze({ id: "lbapi9", label: "Candidate backup 2", envKey: "APPLECMS_LBAPI9_URL", quarantined: true, rights: Object.freeze({ status: "PENDING_RIGHTS", metadataApproved: false, playbackApproved: false }) }),
  Object.freeze({ id: "slapibf", label: "Candidate backup 3", envKey: "APPLECMS_SLAPIBF_URL", quarantined: true, rights: Object.freeze({ status: "PENDING_RIGHTS", metadataApproved: false, playbackApproved: false }) }),
  Object.freeze({ id: "jipinvip1", label: "Candidate backup 4", envKey: "APPLECMS_JIPINVIP1_URL", quarantined: true, rights: Object.freeze({ status: "PENDING_RIGHTS", metadataApproved: false, playbackApproved: false }) }),
]);
export function providerStatus(env = {}) {
  return APPLECMS_QUARANTINE.map(({ id, label, envKey, rights, quarantined }) => ({
    id, label, configured: Boolean(env[envKey]), status: rights.status, quarantined,
    metadataEnabled: false, playbackEnabled: false, operationalState: "NOT_CHECKED",
  }));
}
