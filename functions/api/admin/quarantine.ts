interface Env {
  UNIVERSAL_SOURCES?: KVNamespace;
  ADMIN_QUARANTINE_TOKEN?: string;
}

type QuarantineItem = {
  id: string;
  sourceId: string;
  title: string;
  category: string;
  year: string;
  region: string;
  importedAt: string;
  moderationStatus: "QUARANTINED";
  ageStatus: "UNVERIFIED";
  consentStatus: "UNVERIFIED";
  rightsStatus: "UNVERIFIED";
  playbackEnabled: false;
};

const KEY = "adult-catalog:quarantine:v1";
const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
      "Vary": "Authorization"
    }
  });

function equalSecret(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

function authorized(request: Request, env: Env): boolean {
  const expected = env.ADMIN_QUARANTINE_TOKEN;
  const supplied = request.headers.get("Authorization") || "";
  if (!expected || expected.length < 32 || !supplied.startsWith("Bearer ")) return false;
  return equalSecret(supplied.slice(7), expected);
}

// Ambiguous or unsafe classifications are never made playable by import.
function prohibitedText(value: string): boolean {
  return /minor|under\s*age|child|teen|schoolgirl|loli|rape|non.?consensual|forced|bestial|incest/i.test(value);
}

async function readItems(env: Env): Promise<QuarantineItem[]> {
  return (await env.UNIVERSAL_SOURCES?.get(KEY, "json") as QuarantineItem[] | null) || [];
}

export const onRequestGet = async ({ request, env }: { request: Request; env: Env }) => {
  if (!authorized(request, env)) return json({ ok: false, error: "Admin authorization required." }, 401);
  if (!env.UNIVERSAL_SOURCES) return json({ ok: false, error: "Quarantine storage is not configured." }, 503);
  const items = await readItems(env);
  return json({ ok: true, total: items.length, playbackEnabled: 0, items });
};

export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  if (!authorized(request, env)) return json({ ok: false, error: "Admin authorization required." }, 401);
  if (!env.UNIVERSAL_SOURCES) return json({ ok: false, error: "Quarantine storage is not configured." }, 503);

  let body: any;
  try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid JSON." }, 400); }
  if (!Array.isArray(body?.items) || body.items.length < 1 || body.items.length > 100) {
    return json({ ok: false, error: "Provide 1–100 metadata records per batch." }, 400);
  }

  const current = await readItems(env);
  const seen = new Set(current.map(item => item.id));
  const accepted: QuarantineItem[] = [];
  let rejected = 0;

  for (const raw of body.items) {
    if (!raw || typeof raw !== "object") { rejected++; continue; }
    const sourceId = typeof raw.sourceId === "string" ? raw.sourceId.slice(0, 80) : "";
    const externalId = typeof raw.id === "string" ? raw.id.slice(0, 120) : "";
    const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 240) : "";
    const category = typeof raw.category === "string" ? raw.category.trim().slice(0, 120) : "";
    if (!sourceId || !externalId || !title) { rejected++; continue; }
    if (prohibitedText(title + " " + category)) { rejected++; continue; }

    const id = sourceId + ":" + externalId;
    if (seen.has(id)) continue;
    seen.add(id);
    accepted.push({
      id,
      sourceId,
      title,
      category,
      year: typeof raw.year === "string" || typeof raw.year === "number" ? String(raw.year).slice(0, 8) : "",
      region: typeof raw.region === "string" ? raw.region.slice(0, 80) : "",
      importedAt: new Date().toISOString(),
      moderationStatus: "QUARANTINED",
      ageStatus: "UNVERIFIED",
      consentStatus: "UNVERIFIED",
      rightsStatus: "UNVERIFIED",
      playbackEnabled: false
    });
  }

  if (current.length + accepted.length > 20000) {
    return json({ ok: false, error: "Quarantine capacity reached (20,000 records)." }, 429);
  }
  const next = [...accepted, ...current];
  await env.UNIVERSAL_SOURCES.put(KEY, JSON.stringify(next));
  return json({
    ok: true,
    imported: accepted.length,
    rejected,
    total: next.length,
    note: "Metadata-only quarantine. Media URLs are not stored; playback remains disabled."
  }, 201);
};
