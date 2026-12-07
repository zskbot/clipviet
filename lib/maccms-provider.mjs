import { isAllowedApiUrl, isAllowedMediaUrl } from "./embed-security.mjs";
import {
  hasVideoPermittedUse,
  isProviderRightsApproved,
  isVideoRightsApproved,
  filterRightsApprovedVideos
} from "./provider-rights-gate.mjs";

const text = (value, fallback = "") => typeof value === "string" ? value.trim() : fallback;
const number = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clampPage = value => Math.max(1, Math.min(1_000_000, Math.trunc(number(value, 1)) || 1));

function safeHttps(value) {
  if (typeof value !== "string" || value.length > 2048) return "";
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && !url.username && !url.password && !url.port
      ? url.toString()
      : "";
  } catch { return ""; }
}

export class ProviderError extends Error {
  constructor(providerId, message, options = {}) {
    super(message, options);
    this.name = "ProviderError";
    this.providerId = providerId;
    this.status = Number(options.status) || 0;
    this.code = options.code || "PROVIDER_UPSTREAM_ERROR";
  }
}

/**
 * Parse AppleCMS' three-level playlist grammar:
 * routes separated by $$$, episodes by #, and label/url by the final $.
 * The returned flat records keep routeIndex so callers can group them safely.
 */
export function parseMacCmsPlayUrl(value, playFrom = "") {
  if (typeof value !== "string" || !value.trim()) return [];
  const routeNames = String(playFrom || "").split("$$$");
  return value.split("$$$").flatMap((route, routeIndex) =>
    route.split("#").flatMap((episode, episodeIndex) => {
      const separator = episode.lastIndexOf("$");
      if (separator < 0 || separator === episode.length - 1) return [];
      const label = episode.slice(0, separator).trim() || `Tập ${episodeIndex + 1}`;
      const url = safeHttps(episode.slice(separator + 1).trim());
      if (!url) return [];
      return [{
        label,
        name: label,
        url,
        routeIndex,
        episodeIndex,
        lineName: text(routeNames[routeIndex], `线路${routeIndex + 1}`)
      }];
    })
  );
}

export function groupMacCmsPlayUrls(items = []) {
  const groups = new Map();
  for (const item of items) {
    if (!item || !Number.isInteger(item.routeIndex) || !item.url) continue;
    if (!groups.has(item.routeIndex)) {
      groups.set(item.routeIndex, {
        routeIndex: item.routeIndex,
        lineName: item.lineName || `线路${item.routeIndex + 1}`,
        episodes: []
      });
    }
    groups.get(item.routeIndex).episodes.push({
      index: Number.isInteger(item.episodeIndex) ? item.episodeIndex : groups.get(item.routeIndex).episodes.length,
      name: item.name || item.label || `Tập ${groups.get(item.routeIndex).episodes.length + 1}`,
      url: item.url
    });
  }
  return [...groups.values()].sort((a, b) => a.routeIndex - b.routeIndex);
}

export function normalizeMacCmsItem(item, provider, env = process.env) {
  if (!item || typeof item !== "object") return null;
  const vodId = text(String(item.vod_id ?? ""));
  const title = text(item.vod_name || item.vod_title);
  if (!vodId || !title) return null;

  const providerKey = `maccms:${provider.id}`;
  const playItems = parseMacCmsPlayUrl(item.vod_play_url || "", item.vod_play_from || "");
  const permitted = hasVideoPermittedUse(
    `maccms:${provider.id}:${vodId}`,
    providerKey,
    "owner_hosted_stream",
    env
  ) || hasVideoPermittedUse(
    `maccms:${provider.id}:${vodId}`,
    providerKey,
    "redistribute",
    env
  );
  const allowedPlayItems = permitted
    ? playItems.filter(play => isAllowedMediaUrl(play.url, env.VIDEO_MEDIA_ALLOWED_HOSTS))
    : [];
  const lines = groupMacCmsPlayUrls(allowedPlayItems);

  return {
    uid: `${provider.id}:${vodId}`,
    id: `maccms:${provider.id}:${vodId}`,
    sourceId: provider.id,
    sourceKey: providerKey,
    title: title.slice(0, 240),
    description: text(item.vod_content || item.vod_blurb).slice(0, 4000),
    categoryId: number(item.type_id, 0),
    parentCategoryId: number(item.type_id_1, 0),
    categoryName: text(item.type_name || item.vod_class, "Khác").slice(0, 120),
    year: text(item.vod_year),
    area: text(item.vod_area),
    language: text(item.vod_lang),
    remarks: text(item.vod_remarks),
    duration: text(item.vod_duration || item.vod_remarks).slice(0, 40),
    actors: text(item.vod_actor),
    director: text(item.vod_director),
    publishedAt: text(item.vod_pubdate),
    updatedAt: text(item.vod_time),
    views: number(item.vod_hits, 0),
    score: text(item.vod_score),
    poster: safeHttps(item.vod_pic || item.vod_pic_thumb),
    posterThumb: safeHttps(item.vod_pic_thumb),
    backdrop: safeHttps(item.vod_pic_slide || item.vod_pic),
    videoUrl: lines[0]?.episodes[0]?.url || "",
    embedUrl: "",
    provider: providerKey,
    providerName: provider.name,
    sourceContentId: vodId,
    playLabel: lines[0]?.episodes[0]?.name || "",
    lines
  };
}

function configuredProviders(env = process.env) {
  const raw = env.VIDEO_MACCMS_PROVIDERS_JSON || "[]";
  let entries;
  try { entries = JSON.parse(raw); }
  catch { throw new Error("VIDEO_MACCMS_PROVIDERS_JSON must be valid JSON."); }
  if (!Array.isArray(entries)) throw new Error("VIDEO_MACCMS_PROVIDERS_JSON must be an array.");
  return entries.slice(0, 10).flatMap(entry => {
    if (!entry || typeof entry !== "object") return [];
    const id = text(entry.id);
    const name = text(entry.name, id);
    const apiUrl = safeHttps(entry.apiUrl || entry.api_url);
    if (!/^[a-z0-9][a-z0-9_-]{1,39}$/i.test(id) || !apiUrl) return [];
    if (!isAllowedApiUrl(apiUrl, env.VIDEO_API_ALLOWED_HOSTS)) return [];
    return [{ id, name: name.slice(0, 80), apiUrl }];
  });
}

async function requestMacCms(provider, params) {
  const url = new URL(provider.apiUrl);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && String(value) !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: "application/json",
          "User-Agent": "ClipViet-MacCMS-Adapter/1.1"
        },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) {
        const error = new ProviderError(provider.id, `Provider ${provider.id} returned HTTP ${response.status}`, {
          status: response.status,
          code: "PROVIDER_HTTP_ERROR"
        });
        if (attempt === 0 && (response.status === 429 || response.status >= 500)) {
          await new Promise(resolve => setTimeout(resolve, 500));
          continue;
        }
        throw error;
      }
      let payload;
      try { payload = await response.json(); }
      catch (cause) {
        throw new ProviderError(provider.id, `Provider ${provider.id} returned invalid JSON`, {
          code: "PROVIDER_INVALID_JSON",
          cause
        });
      }
      if (!payload || typeof payload !== "object" || !Array.isArray(payload.list)) {
        throw new ProviderError(provider.id, `Provider ${provider.id} returned an invalid MacCMS payload`, {
          code: "PROVIDER_INVALID_PAYLOAD"
        });
      }
      if (Number(payload.code) !== 1) {
        throw new ProviderError(provider.id, `Provider ${provider.id} returned MacCMS code ${String(payload.code)}`, {
          code: "PROVIDER_API_ERROR"
        });
      }
      return payload;
    } catch (error) {
      lastError = error;
      const retryable = error?.name === "AbortError" || error?.name === "TimeoutError" ||
        error instanceof TypeError;
      if (attempt === 0 && retryable) {
        await new Promise(resolve => setTimeout(resolve, 500));
        continue;
      }
      if (error instanceof ProviderError) throw error;
      throw new ProviderError(provider.id, `Provider ${provider.id} request failed: ${error?.message || "unknown error"}`, {
        code: "PROVIDER_NETWORK_ERROR",
        cause: error
      });
    }
  }
  throw lastError || new ProviderError(provider.id, `Provider ${provider.id} request failed`);
}

function providerById(providerId, env = process.env) {
  const provider = configuredProviders(env).find(item => item.id === providerId);
  if (!provider || !isProviderRightsApproved(`maccms:${provider.id}`, env)) return null;
  return provider;
}

function mapPage(payload, items, requestedPage) {
  return {
    items,
    page: number(payload.page, requestedPage),
    pageCount: number(payload.pagecount, 0),
    total: number(payload.total, 0),
    limit: number(payload.limit, items.length),
    hasNextPage: number(payload.page, requestedPage) < number(payload.pagecount, 0)
  };
}

export async function listMacCmsVideos(providerId, query = {}, env = process.env) {
  const provider = providerById(providerId, env);
  if (!provider) {
    return { items: [], page: clampPage(query.page), pageCount: 0, total: 0, limit: 0, hasNextPage: false, state: "rights_pending" };
  }

  const page = clampPage(query.page);
  const params = { ac: "detail", pg: page };
  if (query.categoryId !== undefined && query.categoryId !== null && String(query.categoryId) !== "") {
    params.t = String(query.categoryId).slice(0, 24);
  }
  if (query.keyword) params.wd = String(query.keyword).trim().slice(0, 100);
  if (query.ids) params.ids = String(query.ids).split(",").slice(0, 10).join(",");

  const payload = await requestMacCms(provider, params);
  const normalized = payload.list
    .map(item => normalizeMacCmsItem(item, provider, env))
    .filter(Boolean);
  const items = filterRightsApprovedVideos(normalized, `maccms:${provider.id}`, env);
  return { ...mapPage(payload, items, page), state: items.length ? "ok" : "empty", sourceId: provider.id };
}

export async function getMacCmsFeed(env = process.env) {
  const configured = configuredProviders(env);
  const providers = configured.filter(provider => isProviderRightsApproved(`maccms:${provider.id}`, env));
  if (!providers.length) {
    return {
      results: [],
      providers: configured.map(provider => ({ id: provider.id, name: provider.name, count: 0, state: "rights_pending" })),
      errors: []
    };
  }
  const settled = await Promise.all(providers.map(async provider => {
    try {
      const page = await listMacCmsVideos(provider.id, { page: 1 }, env);
      return { provider, page, error: null };
    } catch (error) {
      return { provider, page: { items: [], page: 0, pageCount: 0, total: 0, limit: 0 }, error };
    }
  }));
  return {
    results: settled.flatMap(item => item.page.items),
    providers: settled.map(({ provider, page, error }) => ({
      id: provider.id, name: provider.name, count: page.items.length,
      page: page.page, pageCount: page.pageCount, total: page.total, limit: page.limit,
      state: error ? "error" : page.items.length ? "ok" : "empty"
    })),
    errors: settled.filter(item => item.error).map(item => ({
      id: item.provider.id,
      code: item.error.code || "PROVIDER_UPSTREAM_ERROR",
      error: item.error.message
    }))
  };
}

export async function getMacCmsCategories(providerId, env = process.env) {
  const provider = providerById(providerId, env);
  if (!provider) return [];
  const payload = await requestMacCms(provider, { ac: "list" });
  const all = (Array.isArray(payload.class) ? payload.class : []).map(item => ({
    id: number(item.type_id, 0),
    parentId: number(item.type_pid, 0),
    name: text(item.type_name).slice(0, 120)
  })).filter(item => Number.isInteger(item.id) && item.id > 0 && item.name);
  const parentIds = new Set(all.map(item => item.parentId).filter(Boolean));
  return all.filter(item => item.parentId !== 0 && !parentIds.has(item.id));
}

export async function getMacCmsVideoById(id, env = process.env) {
  if (typeof id !== "string" || !id.startsWith("maccms:")) return null;
  const [, providerId, vodId] = id.split(":");
  if (!providerId || !vodId) return null;
  const provider = providerById(providerId, env);
  if (!provider) return null;

  const payload = await requestMacCms(provider, { ac: "detail", ids: vodId });
  const row = payload.list.find(item => String(item.vod_id) === vodId);
  if (!row) return null;
  const normalized = normalizeMacCmsItem(row, provider, env);
  if (!normalized || !isVideoRightsApproved(normalized.id, `maccms:${providerId}`, env, "metadata_only")) return null;

  const canStream = hasVideoPermittedUse(normalized.id, `maccms:${providerId}`, "owner_hosted_stream", env) ||
    hasVideoPermittedUse(normalized.id, `maccms:${providerId}`, "redistribute", env);
  const canEmbed = hasVideoPermittedUse(normalized.id, `maccms:${providerId}`, "official_embed", env);
  return {
    ...normalized,
    videoUrl: canStream ? normalized.videoUrl : "",
    lines: canStream ? normalized.lines : [],
    playItems: canStream ? parseMacCmsPlayUrl(row.vod_play_url || "", row.vod_play_from || "")
      .filter(play => isAllowedMediaUrl(play.url, env.VIDEO_MEDIA_ALLOWED_HOSTS))
      .map(({ label, lineName, routeIndex, episodeIndex, url }) => ({ label, lineName, routeIndex, episodeIndex, url })) : [],
    playbackEnabled: canStream || canEmbed,
    playbackMode: canStream ? "owner_hosted_stream" : canEmbed ? "official_embed" : "metadata_only"
  };
}

export function getMacCmsProviderConfig(env = process.env) {
  return configuredProviders(env).map(({ id, name, apiUrl }) => ({
    id, name, apiHost: new URL(apiUrl).hostname,
    rightsApproved: isProviderRightsApproved(`maccms:${id}`, env)
  }));
}
