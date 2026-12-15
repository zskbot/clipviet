const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff"
};

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...extra } });
}

function getOrigin(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return "";
  let parsed;
  try { parsed = new URL(origin); } catch { return null; }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
  const allowed = new Set(String(env.ALLOWED_ORIGINS || "").split(",").map(v => v.trim()).filter(Boolean));
  return allowed.has(origin) ? origin : null;
}

function cors(origin) {
  return origin ? {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "Accept, Content-Type",
    "access-control-expose-headers": "Content-Type",
    "access-control-max-age": "600",
    "vary": "Origin"
  } : {};
}

function upstreamBase(value, label) {
  let url;
  try { url = new URL(String(value || "")); } catch { throw new Error(label + "_NOT_CONFIGURED"); }
  if (url.protocol !== "https:" || url.username || url.password || !url.hostname.endsWith(".workers.dev")) {
    throw new Error(label + "_INVALID");
  }
  url.pathname = url.pathname.replace(/\/$/, "");
  url.search = "";
  url.hash = "";
  return url;
}

async function relayJson(base, path, searchParams, corsHeaders = {}) {
  const target = new URL(base.toString());
  target.pathname = base.pathname + path;
  if (searchParams) target.search = searchParams.toString();
  const response = await fetch(target.toString(), {
    method: "GET",
    redirect: "manual",
    headers: { "accept": "application/json" }
  });
  if (response.status >= 300 && response.status < 400) {
    return json({ ok: false, error: "Upstream redirects are not followed by the gateway." }, 502);
  }
  const type = response.headers.get("content-type") || "";
  if (!type.includes("application/json")) {
    return json({ ok: false, error: "Upstream did not return JSON.", upstreamStatus: response.status }, 502);
  }
  const body = await response.text();
  if (body.length > 2_000_000) return json({ ok: false, error: "Upstream response exceeds 2 MB." }, 502);
  return new Response(body, {
    status: response.status,
    headers: { ...JSON_HEADERS, ...corsHeaders, "content-type": type }
  });
}

async function handle(request, env) {
  const origin = getOrigin(request, env);
  if (origin === null) return json({ ok: false, error: "Origin not allowed." }, 403);
  const corsHeaders = cors(origin);
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, "") || "/";
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== "GET") return json({ ok: false, error: "Method not allowed." }, 405, { allow: "GET, OPTIONS", ...corsHeaders });

  if (path === "/" || path === "/health" || path === "/v1") {
    return json({
      ok: true,
      service: "clipviet-unified-video-api",
      version: "1.0.0",
      environment: env.ENVIRONMENT || "preview",
      routes: [
        "GET /v1/providers",
        "GET /v1/categories?sourceId={id}",
        "GET /v1/videos?sourceId={id}&page=1&categoryId={id}&keyword={q}",
        "GET /v1/videos/{sourceId}/{videoId}",
        "GET /v1/videos/{sourceId}/{videoId}/playback"
      ],
      playback: "Rights-gated; the gateway never proxies media bytes."
    }, 200, corsHeaders);
  }

  try {
    const catalog = upstreamBase(env.CATALOG_API_URL, "CATALOG_API");
    const playback = upstreamBase(env.PLAYBACK_API_URL, "PLAYBACK_API");

    if (path === "/v1/providers") {
      return relayJson(catalog, "/api/providers", null, corsHeaders);
    }
    if (path === "/v1/categories") {
      const params = new URLSearchParams();
      const sourceId = url.searchParams.get("sourceId");
      if (sourceId) params.set("sourceId", sourceId);
      return relayJson(catalog, "/api/catalog/categories", params, corsHeaders);
    }
    if (path === "/v1/videos") {
      const params = new URLSearchParams();
      for (const key of ["sourceId", "page", "categoryId", "keyword"]) {
        const value = url.searchParams.get(key);
        if (value && value.length <= 200) params.set(key, value);
      }
      return relayJson(catalog, "/api/catalog/videos", params, corsHeaders);
    }

    const detail = path.match(/^\/v1\/videos\/([a-z0-9-]{1,80})\/([a-zA-Z0-9_-]{1,120})$/);
    if (detail) {
      return relayJson(catalog, "/api/providers/" + encodeURIComponent(detail[1]) + "/videos/" + encodeURIComponent(detail[2]), null, corsHeaders);
    }

    const play = path.match(/^\/v1\/videos\/([a-z0-9-]{1,80})\/([a-zA-Z0-9_-]{1,120})\/playback$/);
    if (play) {
      return relayJson(playback,
        "/api/playback/providers/" + encodeURIComponent(play[1]) + "/videos/" + encodeURIComponent(play[2]),
        null, corsHeaders);
    }

    return json({ ok: false, error: "Route not found." }, 404, corsHeaders);
  } catch (error) {
    const code = String(error?.message || "UPSTREAM_ERROR");
    const status = code.endsWith("_NOT_CONFIGURED") ? 503 : code.endsWith("_INVALID") ? 500 : 502;
    return json({ ok: false, error: code }, status, corsHeaders);
  }
}

export default {
  async fetch(request, env) {
    try { return await handle(request, env); }
    catch (error) {
      console.error("unified_video_api_error", error instanceof Error ? error.message : "unknown");
      return json({ ok: false, error: "Internal server error." }, 500);
    }
  }
};
