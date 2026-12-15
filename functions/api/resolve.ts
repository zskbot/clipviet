interface ResolveCandidate { url: string; title: string; kind: "media" | "embed"; mediaType: "hls" | "mp4" | "webm" | "unknown" }
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
function safeTarget(value: unknown, base?: string): URL | null {
  if (typeof value !== "string" || value.length > 4096) return null;
  try {
    const u = new URL(value.trim(), base);
    if (u.protocol !== "https:" || u.username || u.password || u.port || u.hostname === "localhost" || u.hostname.endsWith(".localhost") || u.hostname.endsWith(".local") || u.hostname.endsWith(".internal")) return null;
    const host = u.hostname.replace(/^\[|\]$/g, "");
    if (host.includes(":") || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host === "0.0.0.0") return null;
    return u;
  } catch { return null; }
}
function mediaType(url: URL): ResolveCandidate["mediaType"] {
  const p = url.pathname.toLowerCase();
  if (p.endsWith(".m3u8")) return "hls";
  if (/\.(mp4|m4v)$/.test(p)) return "mp4";
  if (p.endsWith(".webm")) return "webm";
  return "unknown";
}
function decode(value: string): string {
  return value.replace(/&amp;/g, "&").replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");
}
function add(out: ResolveCandidate[], seen: Set<string>, raw: string, title: string, kind: "media" | "embed", base: string) {
  const u = safeTarget(decode(raw), base);
  if (!u || seen.has(u.href)) return;
  const type = mediaType(u);
  if (kind === "media" && type === "unknown") return;
  seen.add(u.href);
  out.push({ url: u.href, title: (title || u.hostname).slice(0, 180), kind, mediaType: type });
}
export const onRequestPost = async ({ request }: { request: Request }) => {
  if (request.headers.get("Origin") !== new URL(request.url).origin) return json({ ok: false, error: "Same-origin request required." }, 403);
  let body: any;
  try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid JSON." }, 400); }
  const target = safeTarget(body?.url);
  if (!target) return json({ ok: false, error: "URL trang phải là HTTPS công khai, không chứa thông tin đăng nhập hoặc cổng tùy chỉnh." }, 400);
  try {
    let response: Response | null = null;
    let current = target;
    for (let hop = 0; hop < 4; hop++) {
      response = await fetch(current.href, { redirect: "manual", headers: { "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1", "User-Agent": "ClipViet-Universal-Resolver/1.0" }, signal: AbortSignal.timeout(12000) });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("Location");
        const next = location ? safeTarget(location, current.href) : null;
        if (!next) return json({ ok: false, error: "Nguồn chuyển hướng tới URL không được hỗ trợ." }, 422);
        current = next;
        continue;
      }
      break;
    }
    if (!response || !response.ok) return json({ ok: false, error: "Không đọc được trang nguồn (HTTP " + (response?.status || 0) + "). Trang có thể yêu cầu đăng nhập hoặc chặn máy chủ." }, 422);
    const contentType = response.headers.get("Content-Type") || "";
    if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) {
      const type = mediaType(current);
      if (type !== "unknown") return json({ ok: true, pageUrl: current.href, title: current.hostname, candidates: [{ url: current.href, title: current.pathname.split("/").pop() || current.hostname, kind: "media", mediaType: type }], scanned: 1 });
      return json({ ok: false, error: "URL này không trả về HTML hoặc định dạng video trực tiếp được hỗ trợ." }, 415);
    }
    const html = (await response.text()).slice(0, 2_000_000);
    const title = decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || current.hostname).replace(/<[^>]+>/g, "").trim());
    const out: ResolveCandidate[] = [];
    const seen = new Set<string>();
    const attrs = /<(video|source|iframe)\b([^>]*)>/gi;
    let match: RegExpExecArray | null;
    while ((match = attrs.exec(html)) && out.length < 60) {
      const tag = match[1].toLowerCase();
      const block = match[2];
      const src = block.match(/\b(?:src|data-src|data-lazy-src)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
      const raw = src?.[1] || src?.[2] || src?.[3];
      if (!raw) continue;
      const label = block.match(/\btitle\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
      const candidateTitle = label?.[1] || label?.[2] || (tag === "iframe" ? "Video nhúng" : "Video");
      if (tag === "iframe") add(out, seen, raw, candidateTitle, "embed", current.href);
      else add(out, seen, raw, candidateTitle, "media", current.href);
    }
    const metas = /<meta\b([^>]+)>/gi;
    while ((match = metas.exec(html)) && out.length < 60) {
      const attrsText = match[1];
      const key = attrsText.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase() || "";
      const val = attrsText.match(/\bcontent\s*=\s*["']([^"']+)["']/i)?.[1];
      if (val && /^(og:video|og:video:url|og:video:secure_url|twitter:player:stream)$/.test(key)) add(out, seen, val, title, "media", current.href);
      if (val && key === "twitter:player") add(out, seen, val, title, "embed", current.href);
    }
    const jsonLd = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    while ((match = jsonLd.exec(html)) && out.length < 60) {
      try {
        const parsed = JSON.parse(match[1]);
        const stack = Array.isArray(parsed) ? [...parsed] : [parsed];
        while (stack.length && out.length < 60) {
          const node = stack.pop();
          if (!node || typeof node !== "object") continue;
          if (Array.isArray(node)) { stack.push(...node); continue; }
          if (node["@type"] === "VideoObject" || node.contentUrl || node.embedUrl) {
            if (typeof node.contentUrl === "string") add(out, seen, node.contentUrl, node.name || title, "media", current.href);
            if (typeof node.embedUrl === "string") add(out, seen, node.embedUrl, node.name || title, "embed", current.href);
          }
          for (const value of Object.values(node)) if (value && typeof value === "object") stack.push(value);
        }
      } catch { /* ignore malformed page metadata */ }
    }
    return json({ ok: true, pageUrl: current.href, title, candidates: out, scanned: out.length, note: out.length ? undefined : "Không tìm thấy media hoặc iframe công khai trong HTML ban đầu. Nội dung render bằng JavaScript, đăng nhập hoặc DRM cần connector riêng." });
  } catch (error) {
    return json({ ok: false, error: error instanceof Error ? error.message : "Không thể phân tích URL nguồn." }, 502);
  }
};
