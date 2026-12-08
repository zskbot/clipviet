const PROVIDERS = new Set(["souavzy", "apiyutu", "lbapi9", "slapibf", "jipinvip1"]);
const MAX_OBJECT_BYTES = 150 * 1024 * 1024;
const MAX_BUCKET_BYTES = 4 * 1024 * 1024 * 1024;
const MAX_OBJECTS = 1000;
const ALLOWED_TYPES = new Set(["video/mp4", "video/webm"]);
const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "access-control-allow-origin": "*", "vary": "Origin" };

export function safeProviderId(value) {
  return typeof value === "string" && PROVIDERS.has(value) ? value : null;
}
export function safeVideoId(value) {
  const id = String(value ?? "");
  return /^[0-9]{1,40}$/.test(id) ? id : null;
}
export function safeHttpsUrl(raw, allowedHosts) {
  let url;
  try { url = new URL(String(raw || "")); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.hostname.endsWith(".local") || url.hostname.endsWith(".internal")) return null;
  const host = url.hostname.toLowerCase();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host === "localhost" || host.endsWith(".localhost")) return null;
  const allowed = Array.isArray(allowedHosts) ? allowedHosts : [];
  if (host.startsWith("[") || host.includes(":")) return null;
  if (!allowed.some(item => typeof item === "string" && host === item.trim().toLowerCase())) return null;
  return url;
}
function json(data, status = 200) { return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS }); }
function constantTimeEqual(a, b) {
  const x = new TextEncoder().encode(String(a || "")), y = new TextEncoder().encode(String(b || ""));
  if (!x.length || x.length !== y.length) return false;
  let diff = 0; for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
function authorized(request, env) {
  const expected = env.MEDIA_INGESTION_ADMIN_TOKEN;
  const header = request.headers.get("Authorization") || "";
  return Boolean(expected && expected.length >= 32 && header.startsWith("Bearer ") && constantTimeEqual(header.slice(7), expected));
}
function catalogBase(env) {
  const url = new URL(String(env.CATALOG_API_URL || ""));
  if (url.protocol !== "https:" || !url.hostname.endsWith(".workers.dev") || url.username || url.password) throw new Error("CATALOG_API_URL_INVALID");
  url.pathname = url.pathname.replace(/\/$/, "");
  url.search = ""; url.hash = "";
  return url;
}
async function catalogVideo(env, providerId, videoId) {
  const base = catalogBase(env);
  const url = new URL(base.toString());
  url.pathname = base.pathname + "/api/providers/" + encodeURIComponent(providerId) + "/videos/" + encodeURIComponent(videoId);
  const response = await fetch(url, { redirect: "manual", headers: { accept: "application/json" }, signal: AbortSignal.timeout(12000) });
  if (!response.ok || response.status >= 300) throw new Error("CATALOG_DETAIL_UNAVAILABLE");
  const type = response.headers.get("content-type") || "";
  if (!type.includes("application/json")) throw new Error("CATALOG_RESPONSE_NOT_JSON");
  const payload = await response.json();
  const video = payload?.data;
  const episode = video?.lines?.[0]?.episodes?.[0];
  if (!video || !episode?.url) throw new Error("VIDEO_HAS_NO_PLAYABLE_EPISODE");
  return { title: String(video.title || "").slice(0, 240), url: episode.url };
}
async function readRights(db, providerId, videoId) {
  return db.prepare("SELECT * FROM media_rights WHERE provider_id=? AND video_id=?").bind(providerId, videoId).first();
}
export function rightsAllowIngest(rights) {
  if (!rights || rights.status !== "APPROVED" || rights.can_download !== 1 || rights.can_store !== 1) return false;
  if (rights.performer_age_verified !== 1 || rights.performer_consent_verified !== 1 || rights.distribution_rights_verified !== 1) return false;
  if (!rights.expires_at || Date.parse(rights.expires_at) <= Date.now()) return false;
  return true;
}
async function saveRights(request, env) {
  const body = await request.json();
  const providerId = safeProviderId(body.providerId), videoId = safeVideoId(body.videoId);
  if (!providerId || !videoId) return json({ ok: false, error: "Invalid providerId or videoId." }, 400);
  const status = body.status === "APPROVED" ? "APPROVED" : body.status === "REVOKED" ? "REVOKED" : "QUARANTINED";
  const canStream = body.canStream === true, canDownload = body.canDownload === true, canStore = body.canStore === true;
  const age = body.performerAgeVerified === true, consent = body.performerConsentVerified === true, distribution = body.distributionRightsVerified === true;
  const hosts = Array.isArray(body.allowedMediaHosts) ? [...new Set(body.allowedMediaHosts.map(x => String(x).toLowerCase()).filter(x => /^[a-z0-9.-]{1,253}$/.test(x) && !x.startsWith(".") && !x.endsWith(".")))].slice(0, 20) : [];
  const evidenceRef = typeof body.evidenceRef === "string" ? body.evidenceRef.trim().slice(0, 500) : "";
  const expiryTimestamp = typeof body.expiresAt === "string" ? Date.parse(body.expiresAt) : NaN;
  const expiresAt = Number.isFinite(expiryTimestamp) ? new Date(expiryTimestamp).toISOString() : "";
  if (status === "APPROVED" && (!(canStream || canDownload || canStore) || !evidenceRef || !expiresAt || !Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now())) {
    return json({ ok: false, error: "Approved rights require at least one explicit permitted use, evidenceRef and a future expiresAt." }, 400);
  }
  if (canStore && (!canDownload || hosts.length === 0)) return json({ ok: false, error: "Storage requires download permission and an explicit media-host allowlist." }, 400);
  const now = new Date().toISOString();
  await env.DB.prepare(`INSERT INTO media_rights
    (provider_id,video_id,status,can_stream,can_download,can_store,performer_age_verified,performer_consent_verified,distribution_rights_verified,allowed_hosts_json,evidence_ref,expires_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(provider_id,video_id) DO UPDATE SET status=excluded.status,can_stream=excluded.can_stream,can_download=excluded.can_download,can_store=excluded.can_store,performer_age_verified=excluded.performer_age_verified,performer_consent_verified=excluded.performer_consent_verified,distribution_rights_verified=excluded.distribution_rights_verified,allowed_hosts_json=excluded.allowed_hosts_json,evidence_ref=excluded.evidence_ref,expires_at=excluded.expires_at,updated_at=excluded.updated_at`)
    .bind(providerId,videoId,status,Number(canStream),Number(canDownload),Number(canStore),Number(age),Number(consent),Number(distribution),JSON.stringify(hosts),evidenceRef,expiresAt || null,now).run();
  return json({ ok: true, providerId, videoId, status, ingestEligible: status === "APPROVED" && canDownload && canStore && age && consent && distribution && hosts.length > 0, streamEligible: status === "APPROVED" && canStream && age && consent && distribution });
}
async function enqueue(request, env) {
  const body = await request.json();
  const providerId = safeProviderId(body.providerId), videoId = safeVideoId(body.videoId);
  if (!providerId || !videoId) return json({ ok: false, error: "Invalid providerId or videoId." }, 400);
  const rights = await readRights(env.DB, providerId, videoId);
  if (!rightsAllowIngest(rights)) return json({ ok: false, error: "Rights are not fully verified for download and storage. Item remains metadata-only." }, 403);
  const existing = await env.DB.prepare("SELECT id,status FROM media_jobs WHERE provider_id=? AND video_id=? AND status IN ('QUEUED','PROCESSING','STORED')").bind(providerId,videoId).first();
  if (existing) return json({ ok: true, jobId: existing.id, status: existing.status, duplicate: true }, 200);
  const id = crypto.randomUUID(), now = new Date().toISOString();
  await env.DB.prepare("INSERT INTO media_jobs (id,provider_id,video_id,status,attempts,created_at,updated_at) VALUES (?,?,?,'QUEUED',0,?,?)").bind(id,providerId,videoId,now,now).run();
  return json({ ok: true, jobId: id, status: "QUEUED" }, 202);
}
async function revokeMedia(request, env) {
  if (!env.DB || !env.MEDIA_BUCKET) return json({ ok: false, error: "DB_OR_MEDIA_BUCKET_NOT_CONFIGURED" }, 503);
  const body = await request.json();
  const providerId = safeProviderId(body.providerId), videoId = safeVideoId(body.videoId);
  if (!providerId || !videoId) return json({ ok: false, error: "Invalid providerId or videoId." }, 400);
  const now = new Date().toISOString();
  await env.DB.prepare("UPDATE media_rights SET status='REVOKED',can_stream=0,can_download=0,can_store=0,updated_at=? WHERE provider_id=? AND video_id=?").bind(now,providerId,videoId).run();
  const rows = await env.DB.prepare("SELECT object_key FROM media_objects WHERE provider_id=? AND video_id=? AND status='STORED'").bind(providerId,videoId).all();
  let deleted = 0;
  for (const row of rows.results || []) {
    await env.MEDIA_BUCKET.delete(row.object_key);
    deleted++;
  }
  await env.DB.prepare("UPDATE media_objects SET status='REVOKED' WHERE provider_id=? AND video_id=? AND status='STORED'").bind(providerId,videoId).run();
  await env.DB.prepare("UPDATE media_jobs SET status='FAILED',error_code='RIGHTS_REVOKED',updated_at=? WHERE provider_id=? AND video_id=? AND status IN ('QUEUED','PROCESSING')").bind(now,providerId,videoId).run();
  return json({ ok: true, providerId, videoId, revoked: true, objectsDeleted: deleted });
}
function boundedStream(body, maxBytes) {
  const reader = body.getReader();
  let total = 0;
  const stream = new ReadableStream({
    async pull(controller) {
      try {
        const chunk = await reader.read();
        if (chunk.done) { controller.close(); return; }
        total += chunk.value.byteLength;
        if (total > maxBytes) {
          await reader.cancel("MEDIA_STREAM_SIZE_LIMIT_EXCEEDED");
          controller.error(new Error("MEDIA_STREAM_SIZE_LIMIT_EXCEEDED"));
          return;
        }
        controller.enqueue(chunk.value);
      } catch (error) { controller.error(error); }
    },
    cancel(reason) { return reader.cancel(reason); }
  });
  return { stream, getBytes: () => total };
}
async function processOne(env) {
  if (!env.DB || !env.MEDIA_BUCKET) throw new Error("DB_OR_MEDIA_BUCKET_NOT_CONFIGURED");
  const now = new Date().toISOString();
  const staleBefore = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  await env.DB.prepare("UPDATE media_jobs SET status='FAILED',error_code='PROCESSING_TIMEOUT',updated_at=? WHERE status='PROCESSING' AND updated_at<?").bind(now,staleBefore).run();
  const job = await env.DB.prepare("SELECT * FROM media_jobs WHERE status='QUEUED' ORDER BY created_at LIMIT 1").first();
  if (!job) return { processed: false, reason: "queue-empty" };
  const claim = await env.DB.prepare("UPDATE media_jobs SET status='PROCESSING',attempts=attempts+1,updated_at=? WHERE id=? AND status='QUEUED' AND NOT EXISTS (SELECT 1 FROM media_jobs WHERE status='PROCESSING' AND id<>?)").bind(now,job.id,job.id).run();
  if (!claim.meta || claim.meta.changes !== 1) return { processed: false, reason: "another-job-is-processing" };
  try {
    const rights = await readRights(env.DB,job.provider_id,job.video_id);
    if (!rightsAllowIngest(rights)) throw new Error("RIGHTS_REVOKED_OR_EXPIRED");
    const media = await catalogVideo(env,job.provider_id,job.video_id);
    const source = safeHttpsUrl(media.url,JSON.parse(rights.allowed_hosts_json || "[]"));
    if (!source) throw new Error("MEDIA_HOST_NOT_ALLOWLISTED");
    if (/\.m3u8(?:$|\?)/i.test(source.href)) throw new Error("HLS_INGEST_NOT_SUPPORTED_USE_AUTHORIZED_SOURCE_PLAYBACK");
    if (!/\.(mp4|webm)(?:$|\?)/i.test(source.href)) throw new Error("UNSUPPORTED_MEDIA_FORMAT");
    const response = await fetch(source, { redirect: "manual", signal: AbortSignal.timeout(60000), headers: { accept: "video/mp4, video/webm" } });
    if (!response.ok || response.status >= 300) throw new Error("MEDIA_FETCH_FAILED");
    const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const length = Number(response.headers.get("content-length"));
    if (!ALLOWED_TYPES.has(type) || !Number.isSafeInteger(length) || length < 1 || length > MAX_OBJECT_BYTES || !response.body) throw new Error("MEDIA_TYPE_OR_SIZE_REJECTED");
    const usage = await env.DB.prepare("SELECT COALESCE(SUM(size_bytes),0) AS bytes,COUNT(*) AS objects FROM media_objects WHERE status='STORED'").first();
    if (Number(usage?.bytes || 0) + length > MAX_BUCKET_BYTES || Number(usage?.objects || 0) >= MAX_OBJECTS) throw new Error("PREVIEW_STORAGE_QUOTA_REACHED");
    const key = "licensed/" + job.provider_id + "/" + job.video_id + "/" + crypto.randomUUID() + (type === "video/webm" ? ".webm" : ".mp4");
    const stream = boundedStream(response.body, MAX_OBJECT_BYTES);
    const object = await env.MEDIA_BUCKET.put(key,stream.stream,{ httpMetadata:{ contentType:type, cacheControl:"private, no-store" }, customMetadata:{ providerId:job.provider_id, videoId:job.video_id, rightsExpiresAt:rights.expires_at } });
    if (stream.getBytes() !== length) {
      await env.MEDIA_BUCKET.delete(key);
      throw new Error("MEDIA_CONTENT_LENGTH_MISMATCH");
    }
    const committedAt = new Date().toISOString();
    const writes = await env.DB.batch([
      env.DB.prepare("INSERT INTO media_objects (provider_id,video_id,object_key,size_bytes,content_type,etag,status,created_at) SELECT ?,?,?,?,?,?,'STORED',? WHERE EXISTS (SELECT 1 FROM media_rights WHERE provider_id=? AND video_id=? AND status='APPROVED' AND can_download=1 AND can_store=1 AND performer_age_verified=1 AND performer_consent_verified=1 AND distribution_rights_verified=1 AND expires_at>?)")
        .bind(job.provider_id,job.video_id,key,length,type,object?.etag || null,committedAt,job.provider_id,job.video_id,committedAt),
      env.DB.prepare("UPDATE media_jobs SET status='STORED',object_key=?,size_bytes=?,error_code=NULL,updated_at=? WHERE id=? AND EXISTS (SELECT 1 FROM media_objects WHERE object_key=?)")
        .bind(key,length,committedAt,job.id,key)
    ]);
    if (!writes[0]?.meta || writes[0].meta.changes !== 1) {
      await env.MEDIA_BUCKET.delete(key);
      throw new Error("RIGHTS_REVOKED_DURING_INGESTION");
    }
    return { processed:true,jobId:job.id,status:"STORED",bytes:length };
  } catch(error) {
    const code = String(error?.message || "INGESTION_FAILED").slice(0,120);
    await env.DB.prepare("UPDATE media_jobs SET status='FAILED',error_code=?,updated_at=? WHERE id=?").bind(code,new Date().toISOString(),job.id).run();
    return { processed:true,jobId:job.id,status:"FAILED",error:code };
  }
}
async function handle(request, env) {
  const url = new URL(request.url), path = url.pathname.replace(/\/$/,"") || "/";
  if (request.method === "OPTIONS") return new Response(null,{status:204,headers:{"access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"Authorization,Content-Type","access-control-max-age":"600"}});
  if (path === "/health" && request.method === "GET") return json({ok:true,service:"clipviet-media-ingestion-preview",environment:env.ENVIRONMENT || "preview",storageConfigured:Boolean(env.MEDIA_BUCKET),databaseConfigured:Boolean(env.DB),ingestionEnabled:env.MEDIA_INGESTION_ENABLED === "true",formats:["mp4","webm"],hls:"stream-only"});
  if (!authorized(request,env)) return json({ok:false,error:"Admin authorization required."},401);
  if (path === "/v1/admin/rights" && request.method === "POST") return saveRights(request,env);
  if (path === "/v1/admin/revoke" && request.method === "POST") return revokeMedia(request,env);
  if (path === "/v1/admin/jobs" && request.method === "POST") {
    if (env.MEDIA_INGESTION_ENABLED !== "true") return json({ok:false,error:"Preview ingestion is disabled until storage billing and bindings are explicitly configured."},503);
    return enqueue(request,env);
  }
  if (path === "/v1/admin/jobs" && request.method === "GET") {
    const rows = await env.DB.prepare("SELECT id,provider_id,video_id,status,attempts,size_bytes,error_code,created_at,updated_at FROM media_jobs ORDER BY created_at DESC LIMIT 100").all();
    return json({ok:true,data:rows.results || []});
  }
  if (path === "/v1/admin/process" && request.method === "POST") {
    if (env.MEDIA_INGESTION_ENABLED !== "true") return json({ok:false,error:"Ingestion disabled."},503);
    return json(await processOne(env));
  }
  return json({ok:false,error:"Not found."},404);
}
export default {
  async fetch(request,env) { try { return await handle(request,env); } catch(error) { console.error("media_ingestion_error",String(error?.message || "unknown")); return json({ok:false,error:"Internal server error."},500); } },
  async scheduled(_event,env,ctx) { if (env.MEDIA_INGESTION_ENABLED === "true") ctx.waitUntil(processOne(env)); }
};
