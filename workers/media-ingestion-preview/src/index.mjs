import { resolveRole } from "../../provider-registry/src/security.mjs";
import { evaluateIngestionEligibility } from "./policy.mjs";
import { getAdapter } from "./adapters/index.mjs";

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers }
});
const equalSecret = (a, b) => {
  const x = new TextEncoder().encode(a || ""), y = new TextEncoder().encode(b || "");
  if (!x.length || x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
};
const clean = (v, n = 180) => typeof v === "string" ? v.trim().slice(0, n) : "";
const isPreview = request => {
  const host = new URL(request.url).hostname.toLowerCase();
  return /^clipviet-media-ingestion-preview\.[a-z0-9-]+\.workers\.dev$/.test(host);
};
async function bodyJson(request) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > 8192) return { error: "Request body too large.", status: 413 };
  const raw = await request.text();
  if (raw.length > 8192) return { error: "Request body too large.", status: 413 };
  try { return { data: JSON.parse(raw || "{}") }; } catch { return { error: "Invalid JSON.", status: 400 }; }
}

export default {
  async fetch(request, env) {
    if (env.INGESTION_ENV !== "preview" || !isPreview(request)) return json({ error: "Preview-only service." }, 404);
    const url = new URL(request.url);
    const allowed = String(env.CORS_ALLOWED_ORIGINS || "").split(",").map(v => v.trim()).filter(Boolean);
    const origin = request.headers.get("origin") || "";
    if (origin && origin !== url.origin && !allowed.includes(origin)) return json({ error: "Origin not allowed." }, 403);
    const cors = origin ? { "access-control-allow-origin": origin, "vary": "Origin" } : {};
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "Authorization, Content-Type" } });
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (request.method === "GET" && (path === "/" || path === "/health")) {
      return json({ ok: true, service: "clipviet-media-ingestion-preview", environment: "preview", databaseConfigured: Boolean(env.PROVIDER_DB), r2Configured: Boolean(env.MEDIA_BUCKET), adapterCount: 0, ingestionEnabled: false, reason: "No provider-specific adapter is approved yet." }, 200, cors);
    }
    if (request.method !== "POST" || path !== "/admin/jobs/plan") return json({ error: "Route not found." }, 404, cors);
    if (!env.PROVIDER_DB) return json({ error: "Preview D1 binding is not configured." }, 503, cors);
    const role = await resolveRole(request, env, equalSecret);
    if (!["admin", "technical", "legal"].includes(role)) return json({ error: "Unauthorized." }, 401, cors);
    const parsed = await bodyJson(request);
    if (parsed.error) return json({ error: parsed.error }, parsed.status, cors);
    const providerId = clean(parsed.data.providerId, 80);
    const sourcePlatform = clean(parsed.data.sourcePlatform, 80);
    const sourceContentId = clean(parsed.data.sourceContentId, 180);
    if (!providerId || !sourcePlatform || !sourceContentId) return json({ error: "providerId, sourcePlatform and sourceContentId are required." }, 400, cors);

    const db = env.PROVIDER_DB;
    const [provider, connector, rights] = await Promise.all([
      db.prepare("SELECT * FROM provider_registry WHERE id=?").bind(providerId).first(),
      db.prepare("SELECT * FROM provider_connectors WHERE provider_id=?").bind(providerId).first(),
      db.prepare("SELECT * FROM provider_content_rights WHERE provider_id=? AND source_platform=? AND source_content_id=?").bind(providerId, sourcePlatform, sourceContentId).first()
    ]);
    const decision = evaluateIngestionEligibility({ provider, connector, rights });
    if (!decision.allowed) return json({ ok: false, eligible: false, reason: decision.reason, action: "metadata_only_or_review_required" }, 409, cors);
    const adapter = getAdapter(connector.connector_id);
    if (!adapter) return json({ ok: false, eligible: true, queued: false, reason: "ADAPTER_NOT_REGISTERED", connectorId: connector.connector_id, next: "Implement and review this provider's official connector adapter before any media fetch." }, 409, cors);
    if (!env.MEDIA_BUCKET) return json({ ok: false, eligible: true, queued: false, reason: "PRIVATE_R2_BINDING_NOT_CONFIGURED" }, 503, cors);
    return json({ ok: false, eligible: true, queued: false, reason: "INGESTION_PROCESSOR_NOT_ENABLED", next: "A reviewed adapter and bounded private storage processor are required." }, 503, cors);
  }
};
