interface Env { UNIVERSAL_SOURCES?: KVNamespace }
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
const PREFIX = "clipviet:library:";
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
  const key = PREFIX + "rate:" + await digest(ip);
  const current = Number(await env.UNIVERSAL_SOURCES.get(key) || "0");
  if (current >= limit) return false;
  await env.UNIVERSAL_SOURCES.put(key, String(current + 1), { expirationTtl: 600 });
  return true;
}
async function listValues<T>(env: Env, prefix: string, max = 10000): Promise<T[]> {
  if (!env.UNIVERSAL_SOURCES) throw new Error("Shared KV storage is not configured.");
  const names: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.UNIVERSAL_SOURCES.list({ prefix: PREFIX + prefix, limit: 1000, ...(cursor ? { cursor } : {}) });
    names.push(...page.keys.map(key => key.name));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor && names.length < max);
  const values: T[] = [];
  for (let i = 0; i < names.length; i += 100) {
    const batch = await Promise.all(names.slice(i, i + 100).map(name => env.UNIVERSAL_SOURCES!.get<T>(name, "json")));
    values.push(...batch.filter((value): value is T => value !== null));
  }
  return values;
}
export const onRequestGet = async ({ request, env }: { request: Request; env: Env }) => {
  if (!env.UNIVERSAL_SOURCES) return json({ ok: false, error: "Shared Preview KV storage is not configured." }, 503);
  try {
    const view = new URL(request.url).searchParams.get("view") || "catalog";
    if (view === "history") {
      const items = await listValues<PlaybackEvent>(env, "event:", 10000);
      items.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
      return json({ ok: true, total: items.length, items: items.slice(0, 50) });
    }
    const items = await listValues<VideoRecord>(env, "video:", 10000);
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return json({ ok: true, total: items.length, items: items.slice(0, 500) });
  } catch (error) {
    return json({ ok: false, error: error instanceof Error ? error.message : "Shared library read failed." }, 503);
  }
};
export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  if (request.headers.get("Origin") !== new URL(request.url).origin) return json({ ok: false, error: "Same-origin request required." }, 403);
  if (!env.UNIVERSAL_SOURCES) return json({ ok: false, error: "Shared Preview KV storage is not configured." }, 503);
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
      const batchId = "batch-" + crypto.randomUUID();
      const candidates: Array<{ url: URL; title: string }> = [];
      const invalid: Array<{ index: number; error: string }> = [];
      input.forEach((item: any, index: number) => {
        const url = safeUrl(item?.url);
        if (!url) { invalid.push({ index, error: "Unsafe or unsupported HTTPS URL." }); return; }
        candidates.push({ url, title: titleFor(item?.title, url) });
      });
      if (!candidates.length) return json({ ok: false, error: "No valid URLs in batch.", invalid }, 400);
      const seen = new Set<string>();
      const unique = candidates.filter(item => {
        if (seen.has(item.url.href)) return false;
        seen.add(item.url.href);
        return true;
      });
      const records: VideoRecord[] = [];
      let duplicates = candidates.length - unique.length;
      for (const item of unique) {
        const videoId = await digest(item.url.href);
        const key = PREFIX + "video:" + videoId;
        const existing = await env.UNIVERSAL_SOURCES.get<VideoRecord>(key, "json");
        if (existing) { duplicates += 1; records.push(existing); continue; }
        records.push({
          schemaVersion: 1, videoId, url: item.url.href, host: item.url.hostname.toLowerCase(),
          title: item.title, mediaType: mediaType(item.url), createdAt: now, updatedAt: now, sourceBatchId: batchId
        });
      }
      const fresh = records.filter(record => record.sourceBatchId === batchId);
      await Promise.all(fresh.map(record => env.UNIVERSAL_SOURCES!.put(PREFIX + "video:" + record.videoId, JSON.stringify(record))));
      const batch = {
        schemaVersion: 1, batchId, createdAt: now, submitted: input.length,
        accepted: records.length, saved: fresh.length, duplicateCount: duplicates,
        videoIds: records.map(record => record.videoId), invalid
      };
      await env.UNIVERSAL_SOURCES.put(PREFIX + "batch:" + batchId, JSON.stringify(batch));
      const total = await env.UNIVERSAL_SOURCES.list({ prefix: PREFIX + "video:", limit: 1000 });
      return json({ ok: true, storage: "cloudflare-kv", batchId, submitted: input.length, accepted: records.length, saved: fresh.length, duplicates, invalid, videoIds: records.map(record => record.videoId), totalAtLeast: total.keys.length, durable: true }, 201);
    }
    if (body?.action === "history") {
      if (!await rateLimit(request, env, 180)) return json({ ok: false, error: "Playback event rate limit reached." }, 429);
      const event = body.event || {};
      if (typeof event.videoId !== "string" || !/^[a-f0-9]{64}$/.test(event.videoId)) return json({ ok: false, error: "Valid videoId required." }, 400);
      const allowed = ["play_requested", "playing", "paused", "ended", "error"];
      if (!allowed.includes(event.event)) return json({ ok: false, error: "Unsupported playback event." }, 400);
      const exists = await env.UNIVERSAL_SOURCES.get(PREFIX + "video:" + event.videoId);
      if (!exists) return json({ ok: false, error: "Video is not in the shared library." }, 404);
      const record: PlaybackEvent = {
        schemaVersion: 1, eventId: crypto.randomUUID(), videoId: event.videoId, occurredAt: now,
        event: event.event, player: ["native-hls", "hls-js", "html5", "unknown"].includes(event.player) ? event.player : "unknown",
        result: event.event === "playing" || event.event === "ended" ? "success" : event.event === "error" ? "failed" : "pending",
        ...(typeof event.errorCode === "string" ? { errorCode: event.errorCode.slice(0, 80) } : {})
      };
      await env.UNIVERSAL_SOURCES.put(PREFIX + "event:" + record.eventId, JSON.stringify(record), { expirationTtl: 60 * 60 * 24 * 365 });
      return json({ ok: true, storage: "cloudflare-kv", event: record, durable: true }, 201);
    }
    return json({ ok: false, error: "Unknown library action." }, 400);
  } catch (error) {
    return json({ ok: false, error: error instanceof Error ? error.message : "Shared library write failed." }, 503);
  }
};
