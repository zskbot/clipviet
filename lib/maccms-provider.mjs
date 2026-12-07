import { isAllowedApiUrl, isAllowedMediaUrl } from "./embed-security.mjs";
import { isProviderRightsApproved, isVideoRightsApproved, hasVideoPermittedUse, filterRightsApprovedVideos } from "./provider-rights-gate.mjs";

const text = (value, fallback = "") => typeof value === "string" ? value.trim() : fallback;
const number = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;

function safeHttps(value) {
  if (typeof value !== "string" || value.length > 2048) return "";
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && !url.username && !url.password && !url.port ? url.toString() : "";
  } catch { return ""; }
}

export function parseMacCmsPlayUrl(value, playFrom = "") {
  if (typeof value !== "string" || !value.trim()) return [];
  const lineNames = String(playFrom || "").split("$$$");
  return value.split("$$$").flatMap((route, routeIndex) =>
    route.split("#").flatMap((episode, episodeIndex) => {
      // Find the final delimiter before the HTTPS URL, not a dollar sign inside a signed URL.
      const mediaStart = episode.indexOf("https://");
      const separator = mediaStart > 0 ? episode.lastIndexOf("$", mediaStart - 1) : -1;
      if (separator < 0 || separator === episode.length - 1) return [];
      const label = episode.slice(0, separator).trim() || `Tập ${episodeIndex + 1}`;
      const url = safeHttps(episode.slice(separator + 1).trim());
      if (!url) return [];
      return [{
        label,
        url,
        routeIndex,
        episodeIndex,
        lineName: lineNames[routeIndex] || `Tuyến ${routeIndex + 1}`
      }];
    })
  );
}

export function normalizeMacCmsItem(item, provider, env = process.env) {
  if (!item || typeof item !== "object") return null;
  const vodId = text(String(item.vod_id ?? ""));
  const title = text(item.vod_name || item.vod_title);
  if (!vodId || !title) return null;
  const play = parseMacCmsPlayUrl(item.vod_play_url || "", item.vod_play_from || "")[0];
  const mediaUrl = play && isAllowedMediaUrl(play.url, env.VIDEO_MEDIA_ALLOWED_HOSTS) ? play.url : "";
  return {
    id: `maccms:${provider.id}:${vodId}`,
    title: title.slice(0, 240),
    description: text(item.vod_content || item.vod_blurb).slice(0, 4000),
    category: text(item.type_name || item.vod_class, "Khác").slice(0, 80),
    year: number(item.vod_year, new Date().getFullYear()),
    duration: text(item.vod_duration || item.vod_remarks, "Chưa cập nhật").slice(0, 40),
    rating: "18+",
    views: number(item.vod_hits, 0),
    poster: safeHttps(item.vod_pic || item.vod_pic_thumb),
    backdrop: safeHttps(item.vod_pic_slide || item.vod_pic),
    videoUrl: mediaUrl,
    embedUrl: "",
    provider: `maccms:${provider.id}`,
    providerName: provider.name,
    sourceId: vodId,
    playLabel: play?.label || ""
  };
}

function configuredProviders(env = process.env) {
  // Providers must be explicitly configured after independent rights review.
  const raw = env.VIDEO_MACCMS_PROVIDERS_JSON || "[]";
  let entries;
  try { entries = JSON.parse(raw); }
  catch { throw new Error("VIDEO_MACCMS_PROVIDERS_JSON must be valid JSON."); }
  if (!Array.isArray(entries)) throw new Error("VIDEO_MACCMS_PROVIDERS_JSON must be an array.");
  return entries.slice(0, 10).flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const id = text(entry.id);
    const name = text(entry.name, id);
    const apiUrl = safeHttps(entry.apiUrl || entry.api_url);
    if (!/^[a-z0-9][a-z0-9_-]{1,39}$/i.test(id) || !apiUrl) return [];
    const allowedHosts = env.VIDEO_API_ALLOWED_HOSTS || "";
    if (!isAllowedApiUrl(apiUrl, allowedHosts)) return [];
    return [{ id, name: name.slice(0, 80), apiUrl }];
  });
}

async function requestMacCms(provider, params) {
  const url = new URL(provider.apiUrl);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: "application/json",
          "User-Agent": "ClipViet-MacCMS-Adapter/1.0"
        },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) {
        const error = new Error(`Provider ${provider.id} returned HTTP ${response.status}`);
        if (attempt === 0 && (response.status === 429 || response.status >= 500)) {
          await new Promise(resolve => setTimeout(resolve, 500));
          continue;
        }
        throw error;
      }
      const payload = await response.json();
      if (!payload || typeof payload !== "object" || !Array.isArray(payload.list)) {
        throw new Error(`Provider ${provider.id} returned an invalid MacCMS payload`);
      }
      if (Number(payload.code) !== 1) {
        throw new Error(`Provider ${provider.id} returned MacCMS code ${String(payload.code)}`);
      }
      return payload;
    } catch (error) {
      lastError = error;
      if (attempt === 0 && (["AbortError", "TimeoutError"].includes(error?.name) || error instanceof TypeError)) {
        await new Promise(resolve => setTimeout(resolve, 500));
        continue;
      }
      throw error;
    }
  }
  throw lastError || new Error(`Provider ${provider.id} request failed`);
}

export async function getMacCmsFeed(env = process.env) {
  const configured = configuredProviders(env);
  const providers = configured.filter(provider => isProviderRightsApproved(`maccms:${provider.id}`, env));
  if (!providers.length) return { results: [], providers: configured.map(provider => ({ id: provider.id, name: provider.name, count: 0, state: "rights_pending" })), errors: [] };
  const settled = await Promise.all(providers.map(async provider => {
    try {
      // AppleCMS ac=detail returns paginated video rows; ac=list is reserved for categories.
      const payload = await requestMacCms(provider, { ac: "detail", pg: 1 });
      const results = filterRightsApprovedVideos(payload.list.map(item => normalizeMacCmsItem(item, provider, env)).filter(Boolean), `maccms:${provider.id}`, env);
      return {
        provider,
        results,
        page: number(payload.page, 1),
        pageCount: number(payload.pagecount, 1),
        total: number(payload.total, results.length),
        limit: number(payload.limit, results.length),
        error: null
      };
    } catch (error) {
      return { provider, results: [], page: 0, pageCount: 0, total: 0, limit: 0, error: error instanceof Error ? error.message : "Provider request failed" };
    }
  }));
  return {
    results: settled.flatMap(item => item.results),
    providers: settled.map(({ provider, results, page, pageCount, total, limit, error }) => ({
      id: provider.id, name: provider.name, count: results.length,
      page, pageCount, total, limit, state: error ? "error" : results.length ? "ok" : "empty"
    })),
    errors: settled.filter(item => item.error).map(item => ({ id: item.provider.id, error: item.error }))
  };
}

export async function getMacCmsCategories(providerId, env = process.env) {
  const provider = configuredProviders(env).find(item => item.id === providerId);
  if (!provider || !isProviderRightsApproved(`maccms:${provider.id}`, env)) return [];
  const payload = await requestMacCms(provider, { ac: "list" });
  const categories = (Array.isArray(payload.class) ? payload.class : []).map(item => ({
    id: Number(item.type_id),
    parentId: Number(item.type_pid) || 0,
    name: text(item.type_name).slice(0, 120)
  })).filter(item => Number.isInteger(item.id) && item.id > 0 && item.name);
  const parentIds = new Set(categories.map(item => item.parentId).filter(Boolean));
  return categories.filter(item => item.parentId !== 0 && !parentIds.has(item.id));
}

export async function getMacCmsVideoById(id, env = process.env) {
  if (typeof id !== "string" || !id.startsWith("maccms:")) return null;
  const [, providerId, vodId] = id.split(":");
  if (!providerId || !vodId) return null;
  const provider = configuredProviders(env).find(item => item.id === providerId);
  if (!provider || !isProviderRightsApproved(`maccms:${providerId}`, env)) return null;
  const payload = await requestMacCms(provider, { ac: "detail", ids: vodId });
  const item = payload.list[0];
  if (!item) return null;
  const normalized = normalizeMacCmsItem(item, provider, env);
  if (!normalized || !isVideoRightsApproved(normalized.id, `maccms:${providerId}`, env, "metadata_only")) return null;
  const playItems = parseMacCmsPlayUrl(item.vod_play_url || "", item.vod_play_from || "");
  const allowedPlayItems = playItems.filter(play => isAllowedMediaUrl(play.url, env.VIDEO_MEDIA_ALLOWED_HOSTS));
  const canStream = hasVideoPermittedUse(normalized.id, `maccms:${providerId}`, "owner_hosted_stream", env) ||
    hasVideoPermittedUse(normalized.id, `maccms:${providerId}`, "redistribute", env);
  return {
    ...normalized,
    videoUrl: canStream ? (allowedPlayItems[0]?.url || "") : "",
    playItems: canStream ? allowedPlayItems.map(({ lineName, label, url }) => ({ lineName, label, url })) : []
  };
}

export function getMacCmsProviderConfig(env = process.env) {
  return configuredProviders(env).map(({ id, name, apiUrl }) => ({
    id, name, apiHost: new URL(apiUrl).hostname
  }));
}
