interface Env {
  CLIPVIET_LIBRARY_GITHUB_TOKEN?: string;
  CLIPVIET_LIBRARY_ADMIN_TOKEN?: string;
  CLIPVIET_LIBRARY_BRANCH?: string;
  UNIVERSAL_SOURCES?: KVNamespace;
}
type VideoRecord = {
  schemaVersion: 1; videoId: string; url: string; host: string; title: string;
  mediaType: "hls" | "mp4" | "webm" | "unknown"; createdAt: string; updatedAt: string; sourceBatchId: string;
};
const OWNER = "WebSandBox";
const REPO = "clipviet-library";
const API = "https://api.github.com";
const headers = (token: string) => ({
  Authorization: "Bearer " + token, Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json"
});
const json = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
});
function safeUrl(value: unknown): URL | null {
  if (typeof value !== "string" || value.length > 4096) return null;
  try {
    const u = new URL(value.trim());
    if (u.protocol !== "https:" || u.username || u.password || u.port || u.hash) return null;
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.includes(":")) return null;
    if (/^\d+(?:\.\d+){3}$/.test(host)) {
      const octets = host.split(".").map(Number);
      if (octets.some(n => n < 0 || n > 255) || octets[0] === 0 || octets[0] === 10 || octets[0] === 127 ||
        octets[0] >= 224 || (octets[0] === 169 && octets[1] === 254) ||
        (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
        (octets[0] === 192 && octets[1] === 168) ||
        (octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127)) return null;
    }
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
function idFor(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || crypto.randomUUID();
}
async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) throw new Error("GitHub API returned HTTP " + response.status);
  return await response.json() as T;
}
async function githubGet<T>(token: string, path: string): Promise<T> {
  return readJson<T>(await fetch(API + path, { headers: headers(token) }));
}
async function readFile<T>(token: string, branch: string, path: string, fallback: T): Promise<T> {
  const response = await fetch(API + "/repos/" + OWNER + "/" + REPO + "/contents/" + path + "?ref=" + encodeURIComponent(branch), { headers: headers(token) });
  if (response.status === 404) return fallback;
  const data = await readJson<{ content: string; encoding: string }>(response);
  const bytes = Uint8Array.from(atob(data.content.replace(/\n/g, "")), c => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}
async function commitFiles(token: string, branch: string, files: Array<{ path: string; content: string }>, message: string) {
  for (let attempt = 0; attempt < 1; attempt++) {
    const ref = await githubGet<{ object: { sha: string } }>(token, "/repos/" + OWNER + "/" + REPO + "/git/ref/heads/" + encodeURIComponent(branch));
    const parent = ref.object.sha;
    const commit = await githubGet<{ tree: { sha: string } }>(token, "/repos/" + OWNER + "/" + REPO + "/git/commits/" + parent);
    const entries = await Promise.all(files.map(async file => {
      const blob = await readJson<{ sha: string }>(await fetch(API + "/repos/" + OWNER + "/" + REPO + "/git/blobs", {
        method: "POST", headers: headers(token), body: JSON.stringify({ content: file.content, encoding: "utf-8" })
      }));
      return { path: file.path, mode: "100644", type: "blob", sha: blob.sha };
    }));
    const tree = await readJson<{ sha: string }>(await fetch(API + "/repos/" + OWNER + "/" + REPO + "/git/trees", {
      method: "POST", headers: headers(token), body: JSON.stringify({ base_tree: commit.tree.sha, tree: entries })
    }));
    const next = await readJson<{ sha: string }>(await fetch(API + "/repos/" + OWNER + "/" + REPO + "/git/commits", {
      method: "POST", headers: headers(token), body: JSON.stringify({ message, tree: tree.sha, parents: [parent] })
    }));
    const update = await fetch(API + "/repos/" + OWNER + "/" + REPO + "/git/refs/heads/" + encodeURIComponent(branch), {
      method: "PATCH", headers: headers(token), body: JSON.stringify({ sha: next.sha, force: false })
    });
    if (update.ok) return next.sha;
    if (update.status !== 409 && update.status !== 422) throw new Error("GitHub ref update failed: HTTP " + update.status);
  }
  throw new Error("Library changed concurrently; retry the request.");
}
function authorized(request: Request, env: Env): boolean {
  const expected = env.CLIPVIET_LIBRARY_ADMIN_TOKEN;
  const supplied = request.headers.get("Authorization") || "";
  if (!expected || !supplied.startsWith("Bearer ")) return false;
  const actual = supplied.slice(7);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}
async function rateLimit(request: Request, env: Env, limit = 20): Promise<boolean> {
  if (!env.UNIVERSAL_SOURCES) return true;
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  const key = "library:write:" + Array.from(new Uint8Array(digest)).map(x => x.toString(16).padStart(2, "0")).join("");
  const current = Number(await env.UNIVERSAL_SOURCES.get(key) || "0");
  if (current >= limit) return false;
  await env.UNIVERSAL_SOURCES.put(key, String(current + 1), { expirationTtl: 600 });
  return true;
}
export const onRequestGet = async ({ request, env }: { request: Request; env: Env }) => {
  if (!env.CLIPVIET_LIBRARY_GITHUB_TOKEN) return json({ ok: false, error: "Library GitHub token is not configured." }, 503);
  const branch = env.CLIPVIET_LIBRARY_BRANCH || "main";
  try {
    const view = new URL(request.url).searchParams.get("view") || "catalog";
    if (view === "history") {
      const ref = await githubGet<{ object: { sha: string } }>(env.CLIPVIET_LIBRARY_GITHUB_TOKEN, "/repos/" + OWNER + "/" + REPO + "/git/ref/heads/" + encodeURIComponent(branch));
      const commit = await githubGet<{ tree: { sha: string } }>(env.CLIPVIET_LIBRARY_GITHUB_TOKEN, "/repos/" + OWNER + "/" + REPO + "/git/commits/" + ref.object.sha);
      const tree = await githubGet<{ tree: Array<{ path: string; type: string; sha: string }> }>(env.CLIPVIET_LIBRARY_GITHUB_TOKEN, "/repos/" + OWNER + "/" + REPO + "/git/trees/" + commit.tree.sha + "?recursive=1");
      const files = tree.tree.filter(x => x.type === "blob" && x.path.startsWith("library/history/") && x.path.endsWith(".json")).sort((a,b) => b.path.localeCompare(a.path)).slice(0, 50);
      const events = await Promise.all(files.map(async file => {
        const blob = await githubGet<{ content: string; encoding: string }>(env.CLIPVIET_LIBRARY_GITHUB_TOKEN, "/repos/" + OWNER + "/" + REPO + "/git/blobs/" + file.sha);
        const bytes = Uint8Array.from(atob(blob.content.replace(/\n/g, "")), c => c.charCodeAt(0));
        return JSON.parse(new TextDecoder().decode(bytes));
      }));
      return json({ ok: true, total: events.length, items: events });
    }
    const index = await readFile<any>(env.CLIPVIET_LIBRARY_GITHUB_TOKEN, branch, "library/index.json", { schemaVersion: 1, total: 0, items: [] });
    return json({ ok: true, total: index.total || index.items?.length || 0, items: index.items || [] });
  } catch (error) { return json({ ok: false, error: error instanceof Error ? error.message : "Library read failed." }, 502); }
};
export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  if (request.headers.get("Origin") !== new URL(request.url).origin) return json({ ok: false, error: "Same-origin request required." }, 403);
  if (!authorized(request, env)) return json({ ok: false, error: "Admin library token required." }, 401);
  if (!env.CLIPVIET_LIBRARY_GITHUB_TOKEN) return json({ ok: false, error: "Library GitHub token is not configured." }, 503);
  let body: any;
  try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid JSON." }, 400); }
  if (!await rateLimit(request, env, body?.action === "history" ? 180 : 20)) return json({ ok: false, error: "Write rate limit reached. Try again in 10 minutes." }, 429);
  const branch = env.CLIPVIET_LIBRARY_BRANCH || "main";
  const now = new Date().toISOString();
  try {
    if (body?.action === "import") {
      const input = Array.isArray(body.items) ? body.items : [body];
      if (!input.length || input.length > 100) return json({ ok: false, error: "Import must contain 1–100 URLs." }, 400);
      const batchId = "batch-" + crypto.randomUUID();
      const batchItems: VideoRecord[] = [];
      const invalid: Array<{ index: number; error: string }> = [];
      input.forEach((item: any, index: number) => {
        const url = safeUrl(item?.url);
        if (!url) { invalid.push({ index, error: "Unsafe or unsupported HTTPS URL." }); return; }
        const videoId = idFor(item?.videoId || crypto.randomUUID());
        batchItems.push({ schemaVersion: 1, videoId, url: url.href, host: url.hostname.toLowerCase(), title: titleFor(item?.title, url), mediaType: mediaType(url), createdAt: now, updatedAt: now, sourceBatchId: batchId });
      });
      if (!batchItems.length) return json({ ok: false, error: "No valid URLs in batch.", invalid }, 400);
      const batchSeen = new Set<string>();
      const uniqueItems = batchItems.filter(item => {
        if (batchSeen.has(item.url)) return false;
        batchSeen.add(item.url);
        return true;
      });
      const duplicateInputCount = batchItems.length - uniqueItems.length;
      const index = await readFile<any>(env.CLIPVIET_LIBRARY_GITHUB_TOKEN, branch, "library/index.json", { schemaVersion: 1, total: 0, items: [] });
      const existing = new Map((index.items || []).map((x: any) => [x.url, x.videoId]));
      const fresh = uniqueItems.filter(x => !existing.has(x.url));
      const duplicateCount = duplicateInputCount + uniqueItems.length - fresh.length;
      const files: Array<{ path: string; content: string }> = [{
        path: "library/batches/" + now.slice(0, 4) + "/" + now.slice(5, 7) + "/" + batchId + ".json",
        content: JSON.stringify({ schemaVersion: 1, batchId, createdAt: now, submitted: input.length, accepted: uniqueItems.length, duplicateCount, items: uniqueItems }, null, 2)
      }];
      for (const item of fresh) files.push({ path: "library/videos/" + item.videoId + ".json", content: JSON.stringify(item, null, 2) });
      const merged = [...fresh, ...(index.items || [])].slice(0, 10000);
      files.push({ path: "library/index.json", content: JSON.stringify({ ...index, schemaVersion: 1, updatedAt: now, total: merged.length, items: merged }, null, 2) });
      const commit = await commitFiles(env.CLIPVIET_LIBRARY_GITHUB_TOKEN, branch, files, "ClipViet: import " + fresh.length + " video URL(s)");
      return json({ ok: true, batchId, commit, submitted: input.length, accepted: uniqueItems.length, saved: fresh.length, duplicates: duplicateCount, invalid, videoIds: uniqueItems.map(item => existing.get(item.url) || item.videoId), total: merged.length }, 201);
    }
    if (body?.action === "history") {
      const event = body.event || {};
      if (typeof event.videoId !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(event.videoId)) return json({ ok: false, error: "Valid videoId required." }, 400);
      const allowed = ["play_requested", "playing", "paused", "ended", "error"];
      if (!allowed.includes(event.event)) return json({ ok: false, error: "Unsupported playback event." }, 400);
      const record = { schemaVersion: 1, eventId: crypto.randomUUID(), videoId: event.videoId, occurredAt: now, event: event.event, player: ["native-hls","hls-js","html5","unknown"].includes(event.player) ? event.player : "unknown", result: event.event === "playing" || event.event === "ended" ? "success" : event.event === "error" ? "failed" : "pending", ...(typeof event.errorCode === "string" ? { errorCode: event.errorCode.slice(0, 80) } : {}) };
      const path = "library/history/" + now.slice(0, 4) + "/" + now.slice(5, 7) + "/" + record.eventId + ".json";
      const commit = await commitFiles(env.CLIPVIET_LIBRARY_GITHUB_TOKEN, branch, [{ path, content: JSON.stringify(record, null, 2) }], "ClipViet: playback " + record.event);
      return json({ ok: true, event: record, commit }, 201);
    }
    return json({ ok: false, error: "Unknown library action." }, 400);
  } catch (error) { return json({ ok: false, error: error instanceof Error ? error.message : "Library write failed." }, 502); }
};
