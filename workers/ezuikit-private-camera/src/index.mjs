const encoder = new TextEncoder();
const ALLOWED_API_HOSTS = new Set([
  "open.ys7.com",
  "ivnopen.ezvizlife.com",
  "iusopen.ezvizlife.com",
  "isaopen.ezvizlife.com",
  "ieuopen.ezvizlife.com",
  "isgpopen.ezvizlife.com",
  "iindiaopen.ezvizlife.com"
]);
let jwksCache = { keys: [], expiresAt: 0 };
let tokenCache = null;

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, private",
      "Pragma": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      ...headers
    }
  });
}
function allowedOrigins(env) {
  return new Set(String(env.CAMERA_ALLOWED_ORIGINS || "").split(",").map(value => value.trim()).filter(Boolean));
}
export function isAllowedOrigin(origin, env) {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    return parsed.origin === origin && parsed.protocol === "https:" && allowedOrigins(env).has(origin);
  } catch { return false; }
}
function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "300",
    "Vary": "Origin"
  };
}
function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(normalized + "=".repeat((4 - normalized.length % 4) % 4)), char => char.charCodeAt(0));
}
function decodePart(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}
function clean(value, max = 200) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
async function accessAuthorized(request, env) {
  const team = clean(env.ACCESS_TEAM_DOMAIN, 120).toLowerCase();
  const audience = clean(env.ACCESS_AUD, 200);
  const groupId = clean(env.CAMERA_ACCESS_GROUP_ID, 200);
  const assertion = request.headers.get("Cf-Access-Jwt-Assertion") || "";
  if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) || !audience || !groupId || !assertion) return false;
  const parts = assertion.split(".");
  if (parts.length !== 3) return false;
  try {
    const header = decodePart(parts[0]);
    const claims = decodePart(parts[1]);
    const now = Math.floor(Date.now() / 1000);
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (header.alg !== "RS256" || !header.kid ||
        claims.iss !== "https://" + team || !audiences.includes(audience) ||
        !claims.sub || !Number.isFinite(claims.exp) || claims.exp <= now ||
        (Number.isFinite(claims.nbf) && claims.nbf > now + 30) ||
        !Array.isArray(claims.groups) || !claims.groups.includes(groupId)) return false;

    if (jwksCache.expiresAt <= Date.now()) {
      const response = await fetch("https://" + team + "/cdn-cgi/access/certs", {
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) return false;
      const body = await response.json();
      if (!Array.isArray(body.keys) || body.keys.length > 20) return false;
      jwksCache = { keys: body.keys, expiresAt: Date.now() + 5 * 60 * 1000 };
    }
    const jwk = jwksCache.keys.find(key => key.kid === header.kid && key.kty === "RSA" && key.use === "sig");
    if (!jwk) return false;
    const key = await crypto.subtle.importKey("jwk", jwk, {
      name: "RSASSA-PKCS1-v1_5", hash: "SHA-256"
    }, false, ["verify"]);
    return await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      decodeBase64Url(parts[2]),
      encoder.encode(parts[0] + "." + parts[1])
    );
  } catch {
    return false;
  }
}
function validApiBase(value) {
  try {
    const url = new URL(value || "https://open.ys7.com");
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        url.pathname !== "/" || url.search || url.hash || !ALLOWED_API_HOSTS.has(url.hostname.toLowerCase())) return null;
    return url.origin;
  } catch { return null; }
}
export function parseSessionInput(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { error: "JSON object required." };
  const mode = value.mode || "live";
  if (mode !== "live") return { error: "Only live camera preview is enabled in this staging scaffold." };
  return { data: { mode: "live", hd: value.hd === true } };
}
export function buildEzOpenUrl(serial, channel, hd = false) {
  const deviceSerial = clean(serial, 32).toUpperCase();
  const channelNo = Number(channel);
  if (!/^[A-Z0-9]{5,32}$/.test(deviceSerial) ||
      !Number.isInteger(channelNo) || channelNo < 1 || channelNo > 64) return "";
  return "ezopen://open.ys7.com/" + deviceSerial + "/" + channelNo + (hd ? ".hd.live" : ".live");
}
function configured(env) {
  return Boolean(env.EZVIZ_APP_KEY && env.EZVIZ_APP_SECRET &&
    env.EZVIZ_DEVICE_SERIAL && env.EZVIZ_CHANNEL_NO &&
    env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD && env.CAMERA_ACCESS_GROUP_ID &&
    env.CAMERA_ALLOWED_ORIGINS);
}
async function createSession(env, mode) {
  const apiBase = validApiBase(env.EZVIZ_API_BASE_URL);
  const sdkDomain = validApiBase(env.EZVIZ_OPEN_DOMAIN || env.EZVIZ_API_BASE_URL || "https://open.ys7.com");
  const ezOpenUrl = buildEzOpenUrl(env.EZVIZ_DEVICE_SERIAL, env.EZVIZ_CHANNEL_NO, mode.hd);
  if (!apiBase || !sdkDomain || !ezOpenUrl) throw new Error("Camera connector configuration is invalid.");
  if (!tokenCache || tokenCache.expireTime <= Date.now() + 60_000) {
    const form = new URLSearchParams({
      appKey: String(env.EZVIZ_APP_KEY),
      appSecret: String(env.EZVIZ_APP_SECRET)
    });
    const response = await fetch(apiBase + "/api/lapp/token/get", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
      body: form.toString(),
      redirect: "error",
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error("EZVIZ token service is unavailable.");
    const payload = await response.json();
    const accessToken = payload?.data?.accessToken;
    const expireTime = Number(payload?.data?.expireTime);
    if (String(payload?.code) !== "200" || typeof accessToken !== "string" ||
        accessToken.length < 16 || accessToken.length > 2048 ||
        !Number.isFinite(expireTime) || expireTime <= Date.now()) {
      throw new Error("EZVIZ did not return a valid access token.");
    }
    tokenCache = { accessToken, expireTime };
  }
  return {
    mode: "live",
    url: ezOpenUrl,
    accessToken: tokenCache.accessToken,
    tokenExpiresAt: new Date(tokenCache.expireTime).toISOString(),
    sdkDomain
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return json({ ok: true, connector: "ezuikit-private-camera", state: "private-preview-scaffold" });
    }
    if (url.pathname !== "/api/session") return json({ error: "Not found." }, 404);
    const origin = request.headers.get("Origin") || "";
    if (!isAllowedOrigin(origin, env)) return json({ error: "Origin is not allowed." }, 403);
    const headers = corsHeaders(origin);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, headers);
    if (!await accessAuthorized(request, env)) return json({ error: "Cloudflare Access authorization required." }, 401, headers);
    if (!configured(env)) return json({ error: "Private camera connector is not configured." }, 503, headers);

    const declared = Number(request.headers.get("Content-Length") || 0);
    if (declared > 1024) return json({ error: "Request body too large." }, 413, headers);
    let input;
    try { input = await request.json(); }
    catch { return json({ error: "Invalid JSON body." }, 400, headers); }
    const parsed = parseSessionInput(input);
    if (parsed.error) return json({ error: parsed.error }, 400, headers);
    try {
      const session = await createSession(env, parsed.data);
      return json({ data: session }, 200, headers);
    } catch {
      return json({ error: "Unable to create a private EZVIZ session. Check provider configuration and device authorization." }, 502, headers);
    }
  }
};
