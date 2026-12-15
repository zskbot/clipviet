interface Env {
  UNIVERSAL_SOURCES?: KVNamespace;
  UNIVERSAL_SOURCES_DB?: D1Database;
}
type VideoRecord = {
  schemaVersion: 1; videoId: string; url: string; host: string; title: string;
  mediaType: "hls" | "mp4" | "webm" | "unknown";
  createdAt: string; updatedAt: string; sourceBatchId: string;
};
type PlaybackEvent = {
  schemaVersion: 1; eventId: string; videoId: string; occurredAt: string;
  event: "play_requested" | "playing" | "paused" | "ended" | "error";
  player: "native-hls" | "hls-js" | "html5" | "unknown";
  result: "success" | "pending" | "failed"; errorCode?: string;
};
const PREFIX = "clipviet:library:rate:";
const json = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
});
function safeUrl(value: unknown): URL | null {
  if (typeof value !== "string" || value.length > 4096) return null;
  try {
    const u = new URL(value.trim());
    if (u.protocol !== "https:" || u.username || u.password || u.port || u.hash) return null;
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
        host.endsWith(".internal") || host.includes(":") || /^\d+(?:\.\d+){3}$/.test(host)) return null;
    if ([...u.searchParams.keys()].some(k => /^(token|access_token|api_key|key|secret|password|auth|signature|sig|expires)$/i.test(k))) return null;
    return u;
  } catch { return null; }
}
function mediaType(url: URL): VideoRecord["mediaType"] {
  const p = url.pathname.toLowerCase();
  if (p.endsWith(".m3u8")) return "hls";
  if (p.endsWith(".mp4") || p.endsWith(".m4v")) return "mp4";
  if (p.endsWith(".webm")) return "webm";
  return "unknown";
}
function titleFor(input: unknown, url: URL): string {
  if (typeof input === "string" && input.trim()) return input.trim().slice(0, 160);
  const leaf = url.pathname.split("/").filter(Boolean).pop() || url.hostname;
  try { return decodeURIComponent(leaf).slice(0, 160); } catch { return leaf.slice(0, 160); }
}
async function digest(value: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return Array.from(bytes).map(x => x.toString(16).padStart(2, "0")).join("");
}
async function rateLimit(request: Request, env: Env, limit: number): Promise<boolean> {
  if (!env.UNIVERSAL_SOURCES) return false;
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const key = PREFIX + await digest(ip);
  const current = Number(await env.UNIVERSAL_SOURCES.get(key) || "0");
  if (current >= limit) return false;
  await env.UNIVERSAL_SOURCES.put(key, String(current + 1), { expirationTtl: 600 });
  return true;
}
function videoFromRow(row: any): VideoRecord {
  return { schemaVersion: 1, videoId: row.video_id, url: row.url, host: row.host, title: row.title,
    mediaType: row.media_type, createdAt: row.created_at, updatedAt: row.updated_at, sourceBatchId: row.source_batch_id };
}
function eventFromRow(row: any): PlaybackEvent {
  return { schemaVersion: 1, eventId: row.event_id, videoId: row.video_id, occurredAt: row.occurred_at,
    event: row.event, player: row.player, result: row.result, ...(row.error_code ? { errorCode: row.error_code } : {}) };
}
export const onRequestGet = async ({ request, env }: { request: Request; env: Env }) => {
  if (!env.UNIVERSAL_SOURCES_DB) return json({ ok: false, error: "Shared Preview D1 database is not bound." }, 503);
  try {
    const view = new URL(request.url).searchParams.get("view") || "catalog";
    if (view === "history") {
      const result = await env.UNIVERSAL_SOURCES_DB.prepare(
        "SELECT event_id, video_id, occurred_at, event, player, result, error_code FROM clipviet_library_history ORDER BY occurred_at DESC LIMIT 50"
      ).all();
      const items = (result.results || []).map(eventFromRow);
      return json({ ok: true, storage: "cloudflare-d1", total: items.length, items });
    }
    const result = await env.UNIVERSAL_SOURCES_DB.prepare(
      "SELECT video_id, url, host, title, media_type, created_at, updated_at, source_batch_id FROM clipviet_library_videos ORDER BY created_at DESC LIMIT 500"
    ).all();
    const items = (result.results || []).map(videoFromRow);
    const count = await env.UNIVERSAL_SOURCES_DB.prepare("SELECT COUNT(*) AS total FROM clipviet_library_videos").first<{ total: number }>();
    return json({ ok: true, storage: "cloudflare-d1", total: count?.total || 0, items });
  } catch (error) {
    return json({ ok: false, error: error instanceof Error ? error.message : "Shared library read failed." }, 503);
  }
};
export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  if (request.headers.get("Origin") !== new URL(request.url).origin) return json({ ok: false, error: "Same-origin request required." }, 403);
  if (!env.UNIVERSAL_SOURCES_DB || !env.UNIVERSAL_SOURCES) return json({ ok: false, error: "Preview D1/KV storage is not fully bound." }, 503);
  const length = Number(request.headers.get("Content-Length") || "0");
  if (length > 1_000_000) return json({ ok: false, error: "Request payload exceeds 1 MB." }, 413);
  let body: any;
  try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid JSON." }, 400); }
  const now = new Date().toISOString();
  try {
    if (body?.action === "import") {
      if (!await rateLimit(request, env, 20)) return json({ ok: false, error: "Import rate limit reached. Try again in 10 minutes." }, 429);
      const input = Array.isArray(body.items) ? body.items : [body];
      if (!input.length || input.length > 100) return json({ ok: false, error: "Import must contain 1–100 URLs." }, 400);
      const invalid: Array<{ index: number; error: string }> = [];
      const byUrl = new Map<string, { url: URL; title: string }>();
      input.forEach((item: any, index: number) => {
        const url = safeUrl(item?.url);
        if (!url) { invalid.push({ index, error: "Unsafe or unsupported HTTPS URL." }); return; }
        if (!byUrl.has(url.href)) byUrl.set(url.href, { url, title: titleFor(item?.title, url) });
      });
      if (!byUrl.size) return json({ ok: false, error: "No valid URLs in batch.", invalid }, 400);
      const batchId = "batch-" + crypto.randomUUID();
      const records: VideoRecord[] = [];
      for (const item of byUrl.values()) {
        const videoId = await digest(item.url.href);
        records.push({ schemaVersion: 1, videoId, url: item.url.href, host: item.url.hostname.toLowerCase(),
          title: item.title, mediaType: mediaType(item.url), createdAt: now, updatedAt: now, sourceBatchId: batchId });
      }
      const statements: D1PreparedStatement[] = [];
      for (let offset = 0; offset < records.length; offset += 10) {
        const chunk = records.slice(offset, offset + 10);
        const sql = "INSERT OR IGNORE INTO clipviet_library_videos (video_id,url,host,title,media_type,created_at,updated_at,source_batch_id) VALUES " +
          chunk.map(() => "(?,?,?,?,?,?,?,?)").join(",");
        const bindings = chunk.flatMap(item => [item.videoId, item.url, item.host, item.title, item.mediaType, item.createdAt, item.updatedAt, item.sourceBatchId]);
        statements.push(env.UNIVERSAL_SOURCES_DB.prepare(sql).bind(...bindings));
      }
      const batchInsert = env.UNIVERSAL_SOURCES_DB.prepare(
        "INSERT INTO clipviet_library_batches (batch_id,created_at,submitted,accepted,saved,duplicate_count,invalid_json,video_ids_json) VALUES (?,?,?,?,(SELECT COUNT(*) FROM clipviet_library_videos WHERE source_batch_id=?),(? - ? - (SELECT COUNT(*) FROM clipviet_library_videos WHERE source_batch_id=?)),?,?)"
      ).bind(batchId, now, input.length, records.length, batchId, input.length, invalid.length, batchId, JSON.stringify(invalid), JSON.stringify(records.map(item => item.videoId)));
      statements.push(batchInsert);
      await env.UNIVERSAL_SOURCES_DB.batch(statements);
      const batchResult = await env.UNIVERSAL_SOURCES_DB.prepare(
        "SELECT saved, duplicate_count FROM clipviet_library_batches WHERE batch_id = ?"
      ).bind(batchId).first<{ saved: number; duplicate_count: number }>();
      const saved = batchResult?.saved || 0;
      const duplicates = batchResult?.duplicate_count || 0;
      const total = await env.UNIVERSAL_SOURCES_DB.prepare("SELECT COUNT(*) AS total FROM clipviet_library_videos").first<{ total: number }>();
      return json({ ok: true, storage: "cloudflare-d1", batchId, submitted: input.length, accepted: records.length,
        saved, duplicates, invalid,
        videoIds: records.map(item => item.videoId), total: total?.total || 0, durable: true }, 201);
    }
    if (body?.action === "history") {
      if (!await rateLimit(request, env, 180)) return json({ ok: false, error: "Playback event rate limit reached." }, 429);
      const event = body.event || {};
      if (typeof event.videoId !== "string" || !/^[a-f0-9]{64}$/.test(event.videoId)) return json({ ok: false, error: "Valid videoId required." }, 400);
      const allowed = ["play_requested", "playing", "paused", "ended", "error"];
      if (!allowed.includes(event.event)) return json({ ok: false, error: "Unsupported playback event." }, 400);
      const video = await env.UNIVERSAL_SOURCES_DB.prepare("SELECT video_id FROM clipviet_library_videos WHERE video_id = ?").bind(event.videoId).first();
      if (!video) return json({ ok: false, error: "Video is not in the shared library." }, 404);
      const record: PlaybackEvent = {
        schemaVersion: 1, eventId: crypto.randomUUID(), videoId: event.videoId, occurredAt: now,
        event: event.event, player: ["native-hls", "hls-js", "html5", "unknown"].includes(event.player) ? event.player : "unknown",
        result: event.event === "playing" || event.event === "ended" ? "success" : event.event === "error" ? "failed" : "pending",
        ...(typeof event.errorCode === "string" ? { errorCode: event.errorCode.slice(0, 80) } : {})
      };
      await env.UNIVERSAL_SOURCES_DB.prepare(
        "INSERT INTO clipviet_library_history (event_id,video_id,occurred_at,event,player,result,error_code) VALUES (?,?,?,?,?,?,?)"
      ).bind(record.eventId, record.videoId, record.occurredAt, record.event, record.player, record.result, record.errorCode || null).run();
      return json({ ok: true, storage: "cloudflare-d1", event: record, durable: true }, 201);
    }
    return json({ ok: false, error: "Unknown library action." }, 400);
  } catch (error) {
    return json({ ok: false, error: error instanceof Error ? error.message : "Shared library write failed." }, 503);
  }
};
