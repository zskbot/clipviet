#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REQUIRED = [
  "video_id", "provider_id", "title", "creator", "source_content_id",
  "source_url", "rights_holder", "license_reference", "evidence_url",
  "documentation_url", "expires_at", "territories", "permitted_uses", "source_verified", "ownership_verified", "performer_age_verified", "performer_consent_verified"
];
const FORBIDDEN_MEDIA_KEYS = new Set([
  "video_url", "media_url", "stream_url", "play_url", "hls_url",
  "mp4_url", "embed_url", "vod_play_url", "download_url"
]);

function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field.length === 0) quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field.replace(/\r$/, "")); rows.push(row); row = []; field = ""; }
    else field += c;
  }
  if (quoted) throw new Error("CSV contains an unterminated quoted field.");
  if (field.length || row.length) { row.push(field.replace(/\r$/, "")); rows.push(row); }
  const [header, ...data] = rows;
  if (!header?.length) throw new Error("CSV header row is missing.");
  const keys = header.map(value => value.trim());
  if (new Set(keys).size !== keys.length) throw new Error("CSV contains duplicate column names.");
  return data.filter(values => values.some(value => value.trim() !== "")).map(values =>
    Object.fromEntries(keys.map((key, index) => [key, values[index] ?? ""]))
  );
}

function list(value) {
  if (Array.isArray(value)) return value.map(String).map(x => x.trim()).filter(Boolean);
  return String(value ?? "").split(/[;|]/).map(x => x.trim()).filter(Boolean);
}
function httpsUrl(value) {
  try { const url = new URL(String(value)); return url.protocol === "https:" && !!url.hostname; }
  catch { return false; }
}
function validateRecord(input, now) {
  const errors = [];
  const record = Object.fromEntries(Object.entries(input).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v]));
  for (const key of REQUIRED) if (record[key] == null || String(record[key]).trim() === "") errors.push("MISSING_" + key.toUpperCase());
  for (const key of Object.keys(record)) if (FORBIDDEN_MEDIA_KEYS.has(key.toLowerCase())) errors.push("MEDIA_URL_FIELD_NOT_ACCEPTED");
  for (const key of ["source_url", "evidence_url", "documentation_url"]) {
    if (record[key] && !httpsUrl(record[key])) errors.push("INVALID_HTTPS_" + key.toUpperCase());
  }
  const expiry = Date.parse(record.expires_at);
  if (record.expires_at && (!Number.isFinite(expiry) || expiry <= now)) errors.push("RIGHTS_EXPIRED_OR_INVALID");
  const territories = list(record.territories);
  const permittedUses = list(record.permitted_uses);
  if (record.territories && !territories.some(x => x === "GLOBAL" || x === "VN")) errors.push("TERRITORY_NOT_SUPPORTED_FOR_VN");
  if (record.permitted_uses && !permittedUses.includes("metadata_only")) errors.push("METADATA_USE_NOT_GRANTED");
  for (const key of ["source_verified", "ownership_verified", "performer_age_verified", "performer_consent_verified"]) {\n    if (String(record[key]).toLowerCase() !== "true") errors.push("VERIFICATION_NOT_CONFIRMED_" + key.toUpperCase());\n  }\n  const evidenceComplete = REQUIRED.every(key => record[key] != null && String(record[key]).trim() !== "") &&\n    ["source_verified", "ownership_verified", "performer_age_verified", "performer_consent_verified"].every(key => String(record[key]).toLowerCase() === "true") &&
    httpsUrl(record.evidence_url) && httpsUrl(record.documentation_url) &&
    Number.isFinite(expiry) && expiry > now && territories.some(x => x === "GLOBAL" || x === "VN") &&
    permittedUses.includes("metadata_only");
  return {
    videoId: record.video_id || null,
    providerId: record.provider_id || null,
    status: errors.length ? "PENDING_REVIEW" : evidenceComplete ? "READY_FOR_HUMAN_REVIEW" : "PENDING_REVIEW",
    errors: [...new Set(errors)],
    metadata: {
      title: record.title || "",
      creator: record.creator || "",
      sourceContentId: record.source_content_id || "",
      sourceUrl: record.source_url || ""
    },
    rightsEvidence: {
      rightsHolder: record.rights_holder || "",
      licenseReference: record.license_reference || "",
      evidenceUrl: record.evidence_url || "",
      documentationUrl: record.documentation_url || "",
      expiresAt: record.expires_at || "",
      territories,
      permittedUses
    },
    publication: { catalogImport: false, publicListing: false, playback: false, requiresHumanApproval: true }
  };
}

export function validateImport(input, now = Date.now()) {
  const rows = Array.isArray(input) ? input : input?.videos;
  if (!Array.isArray(rows)) throw new Error("Input must be a JSON array or an object with a videos array.");
  const seen = new Set();
  const results = rows.map((row, index) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      return { row: index + 1, status: "REJECTED", errors: ["ROW_MUST_BE_OBJECT"], publication: { catalogImport: false, publicListing: false, playback: false } };
    }
    const result = validateRecord(row, now);
    const key = result.videoId && result.providerId ? result.providerId + ":" + result.videoId : "";
    if (key && seen.has(key)) { result.status = "REJECTED"; result.errors.push("DUPLICATE_PROVIDER_VIDEO_ID"); }
    if (key) seen.add(key);
    return { row: index + 1, ...result };
  });
  return {
    schemaVersion: 1,
    generatedAt: new Date(now).toISOString(),
    mode: "VALIDATE_ONLY_NO_CATALOG_WRITE",
    summary: {
      total: results.length,
      readyForHumanReview: results.filter(x => x.status === "READY_FOR_HUMAN_REVIEW").length,
      pendingReview: results.filter(x => x.status === "PENDING_REVIEW").length,
      rejected: results.filter(x => x.status === "REJECTED").length
    },
    records: results,
    notice: "READY_FOR_HUMAN_REVIEW is not approval. No record is imported, listed, or playable automatically."
  };
}

async function main() {
  const args = process.argv.slice(2);
  const get = name => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1]; };
  const inputPath = get("--input"), outputPath = get("--output");
  if (!inputPath || !outputPath) throw new Error("Usage: node scripts/video-rights-importer.mjs --input <file.json|file.csv> --output <report.json>");
  const source = await readFile(inputPath, "utf8");
  const input = inputPath.toLowerCase().endsWith(".csv") ? { videos: parseCsv(source) } : JSON.parse(source);
  const report = validateImport(input);
  await writeFile(outputPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  process.stdout.write(JSON.stringify(report.summary) + "\n");
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { process.stderr.write(error.message + "\n"); process.exitCode = 1; });
}
