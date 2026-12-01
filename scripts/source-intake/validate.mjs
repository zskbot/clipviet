import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const APPLECMS_PATH = /\/api\.php\/provide\/vod\/?$/i;
const SECRET_KEYS = new Set(["apikey", "accesskey", "accesstoken", "token", "secret", "clientsecret", "refreshtoken", "password", "passwd", "cookie", "authorization", "privatekey", "sessionid", "credential", "clientcredential"]);
const SECRET_QUERY = /^(?:key|api[_-]?key|apikey|access[_-]?key|access[_-]?token|token|secret|client[_-]?secret|password|passwd|auth|authorization|cookie|signature|sig|x-amz-signature)$/i;
const MEDIA_EXT = /\.(?:m3u8|mpd|mp4|m4v|mov|ts|flv|mkv|webm|mp3|aac)(?:$|\/)/i;
const RIGHTS_SCOPES = new Set(["metadata", "official_embed", "owner_hosted_stream", "redistribute"]);

const text = (value, max = 500) => typeof value === "string" ? value.trim().slice(0, max) : "";
const unique = values => [...new Set(values)];
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);

function containsSecretMaterial(value, key = "") {
  const normalizedKey = String(key).toLowerCase().replace(/[^a-z0-9]/g, "");
  if (SECRET_KEYS.has(normalizedKey)) return true;
  if (typeof value === "string") {
    return /\bBearer\s+[A-Za-z0-9._~+/-]+=*/i.test(value) ||
      /(?:^|\n)\s*(?:cookie|set-cookie|authorization)\s*:/i.test(value) ||
      /(?:api[_-]?key|access[_-]?key|access[_-]?token|key|token|secret|credential|signature|sig|password|passwd|cookie|authorization)\s*[:=]\s*[^\s,;]+/i.test(value);
  }
  if (Array.isArray(value)) return value.some(item => containsSecretMaterial(item));
  if (isObject(value)) return Object.entries(value).some(([childKey, child]) => containsSecretMaterial(child, childKey));
  return false;
}

export function normalizeCandidateUrl(input) {
  const raw = text(input, 4096);
  if (!raw) return { error: "empty_url" };
  let url;
  try { url = new URL(raw); } catch { return { error: "malformed_url" }; }
  if (!["http:", "https:"].includes(url.protocol)) return { error: "unsupported_protocol" };
  if (url.username || url.password) return { error: "url_credentials_forbidden" };
  if (url.port && !((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80"))) {
    return { error: "nonstandard_port_requires_review" };
  }
  if (url.hostname === "localhost" || url.hostname.endsWith(".localhost") || url.hostname.endsWith(".local") || url.hostname.endsWith(".internal")) {
    return { error: "non_public_host_forbidden" };
  }
  if (MEDIA_EXT.test(url.pathname)) return { error: "private_or_direct_media_url_forbidden" };
  for (const key of url.searchParams.keys()) {
    if (SECRET_QUERY.test(key)) return { error: "secret_or_signed_url_forbidden" };
  }
  url.hash = "";
  url.hostname = url.hostname.toLowerCase();
  if ((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80")) url.port = "";
  return { url: url.href };
}

export function classifySourceUrl(candidateUrl) {
  try {
    const url = new URL(candidateUrl);
    return APPLECMS_PATH.test(url.pathname) ? "applecms_api_candidate" : "website_candidate";
  } catch {
    return "unknown";
  }
}

function parseCsv(input) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') { cell += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell.length === 0) quoted = true;
    else if (char === ",") { row.push(cell); cell = ""; }
    else if (char === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += char;
  }
  if (quoted) return { error: "malformed_csv_unclosed_quote" };
  if (cell.length || row.length) { row.push(cell.replace(/\r$/, "")); rows.push(row); }
  const nonEmpty = rows.filter(r => r.some(v => text(v)));
  if (nonEmpty.length < 2) return { error: "csv_requires_header_and_rows" };
  const headers = nonEmpty[0].map(v => text(v).replace(/^\uFEFF/, "").toLowerCase().replace(/[\s-]+/g, "_"));
  if (!headers.includes("url") && !headers.includes("sourceurl") && !headers.includes("source_url")) return { error: "csv_missing_url_column" };
  return { items: nonEmpty.slice(1).map(values => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""]))) };
}

export function parseCandidateInput(input) {
  if (Array.isArray(input)) return { items: input };
  if (isObject(input)) {
    if (Array.isArray(input.sources)) return { items: input.sources };
    return { items: [input] };
  }
  if (typeof input !== "string") return { error: "unsupported_input_type" };
  const value = input.trim();
  if (!value) return { error: "empty_input" };
  if (value.startsWith("{") || value.startsWith("[")) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return { items: parsed };
      if (isObject(parsed) && Array.isArray(parsed.sources)) return { items: parsed.sources };
      if (isObject(parsed)) return { items: [parsed] };
      return { error: "json_must_be_object_or_array" };
    } catch { return { error: "malformed_json" }; }
  }
  const firstLine = value.split(/\r?\n/, 1)[0];
  if (firstLine.includes(",") && /(^|,)(url|sourceurl|source_url)(,|$)/i.test(firstLine.replace(/\s/g, ""))) return parseCsv(value);
  return { items: value.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(url => ({ url })) };
}

function normalizeAuthMode(value) {
  const normalized = text(value, 40).toLowerCase().replace(/[\s-]+/g, "_");
  const modes = {
    none: "NONE", no_auth: "NONE", "không_cần_xác_thực": "NONE",
    api_key: "API_KEY", apikey: "API_KEY",
    oauth2: "OAUTH2", "oauth_2.0": "OAUTH2",
    signed_request: "SIGNED_REQUEST", signed: "SIGNED_REQUEST"
  };
  return modes[normalized] || "UNKNOWN";
}

export function validateBatch(input) {
  const parsed = parseCandidateInput(input);
  if (parsed.error) return { records: [], duplicates: [], errors: [{ index: 0, code: parsed.error }], groups: { website: [], applecms: [] }, networkRequests: 0 };
  const records = [];
  const duplicates = [];
  const errors = [];
  const seen = new Map();

  parsed.items.forEach((item, index) => {
    const candidate = typeof item === "string" ? { url: item } : item;
    if (!isObject(candidate)) {
      errors.push({ index, code: "record_must_be_object" });
      return;
    }
    if (containsSecretMaterial(candidate)) {
      errors.push({ index, code: "secret_material_detected" });
      return;
    }
    const rawUrl = candidate.url ?? candidate.sourceUrl ?? candidate.source_url ?? candidate.endpoint;
    const normalized = normalizeCandidateUrl(rawUrl);
    if (normalized.error) {
      errors.push({ index, code: normalized.error });
      return;
    }
    const sourceUrl = normalized.url;
    if (seen.has(sourceUrl)) {
      duplicates.push({ index, duplicateOf: seen.get(sourceUrl) });
      return;
    }
    seen.set(sourceUrl, index);
    const sourceType = classifySourceUrl(sourceUrl);
    const evidence = {
      apiDocsUrl: safeHttpsUrl(candidate.apiDocsUrl ?? candidate.api_docs_url),
      rightsEvidenceRef: safeHttpsUrl(candidate.rightsEvidenceUrl ?? candidate.rights_evidence_url),
      rightsHolder: text(candidate.rightsHolder ?? candidate.rights_holder, 180),
      licenseReference: text(candidate.licenseReference ?? candidate.license_reference, 240),
      territories: Array.isArray(candidate.territories) ? unique(candidate.territories.map(v => text(v, 16).toUpperCase()).filter(Boolean)) : [],
      licenseExpiresAt: text(candidate.licenseExpiresAt ?? candidate.license_expires_at, 40),
      permittedScopes: Array.isArray(candidate.permittedScopes ?? candidate.permitted_scopes) ? unique(candidate.permittedScopes ?? candidate.permitted_scopes) : []
    };
    const rightsDecision = evaluateSourceRights({
      ...candidate,
      sourceUrl,
      apiDocsUrl: candidate.apiDocsUrl ?? candidate.api_docs_url,
      rightsEvidenceUrl: candidate.rightsEvidenceUrl ?? candidate.rights_evidence_url,
      rightsHolder: candidate.rightsHolder ?? candidate.rights_holder,
      licenseReference: candidate.licenseReference ?? candidate.license_reference,
      territories: candidate.territories,
      licenseExpiresAt: candidate.licenseExpiresAt ?? candidate.license_expires_at,
      permittedScopes: candidate.permittedScopes ?? candidate.permitted_scopes,
      manualReview: candidate.manualReview ?? candidate.manual_review,
      providerRightsVerified: candidate.providerRightsVerified ?? candidate.provider_rights_verified,
      officialApiDocsVerified: candidate.officialApiDocsVerified ?? candidate.official_api_docs_verified
    });
    records.push({
      sourceId: text(candidate.sourceId ?? candidate.source_id, 100) || `candidate-${index + 1}`,
      sourceUrl,
      host: new URL(sourceUrl).hostname,
      sourceType,
      rightsHolder: evidence.rightsHolder,
      licenseReference: evidence.licenseReference,
      rightsEvidenceUrl: evidence.rightsEvidenceRef,
      territories: evidence.territories,
      licenseExpiresAt: evidence.licenseExpiresAt,
      permittedScopes: evidence.permittedScopes,
      status: rightsDecision.status,
      rightsStatus: rightsDecision.rightsStatus,
      quarantine: rightsDecision.quarantine,
      metadataQueueEligible: rightsDecision.metadataQueueEligible,
      catalogWriteEnabled: false,
      playbackEnabled: false,
      authMode: normalizeAuthMode(candidate.authMode ?? candidate.auth_mode),
      providerRightsVerified: candidate.providerRightsVerified === true || candidate.provider_rights_verified === true,
      officialApiDocsVerified: candidate.officialApiDocsVerified === true || candidate.official_api_docs_verified === true,
      manualReview: isObject(candidate.manualReview ?? candidate.manual_review) ? {
        status: text((candidate.manualReview ?? candidate.manual_review).status, 24),
        reviewer: text((candidate.manualReview ?? candidate.manual_review).reviewer, 120),
        reviewedAt: text((candidate.manualReview ?? candidate.manual_review).reviewedAt, 40),
        reason: text((candidate.manualReview ?? candidate.manual_review).reason, 500),
        evidenceRefs: Array.isArray((candidate.manualReview ?? candidate.manual_review).evidenceRefs)
          ? unique((candidate.manualReview ?? candidate.manual_review).evidenceRefs.map(v => redactDiagnostic(text(v, 160))).filter(Boolean))
          : []
      } : null,
      evidence,
      technical: {
        catalogEndpoint: text(candidate.catalogEndpoint ?? candidate.catalog_endpoint, 240),
        detailEndpoint: text(candidate.detailEndpoint ?? candidate.detail_endpoint, 240),
        schemaReference: safeHttpsUrl(candidate.schemaReference ?? candidate.schema_reference),
        pagination: text(candidate.pagination, 240),
        rateLimit: text(candidate.rateLimit ?? candidate.rate_limit, 240),
        mediaHostAllowlist: Array.isArray(candidate.mediaHostAllowlist ?? candidate.media_host_allowlist)
          ? unique((candidate.mediaHostAllowlist ?? candidate.media_host_allowlist).map(v => text(v, 253).toLowerCase()).filter(Boolean))
          : []
      },
      issues: rightsDecision.reason === "metadata_license_verified_manual_review" ? [] : [rightsDecision.reason]
    });
  });

  const groups = {
    website: records.filter(record => record.sourceType === "website_candidate").map(record => record.sourceId),
    applecms: records.filter(record => record.sourceType === "applecms_api_candidate").map(record => record.sourceId)
  };
  return { records, duplicates, errors, groups, networkRequests: 0 };
}

function safeHttpsUrl(value) {
  const normalized = normalizeCandidateUrl(value);
  if (normalized.error || !normalized.url.startsWith("https://")) return "";
  return normalized.url;
}

function manualDecisionIs(decision, expected) {
  return isObject(decision) && decision.status === expected &&
    Boolean(text(decision.reviewer, 120)) &&
    Number.isFinite(Date.parse(decision.reviewedAt)) &&
    Boolean(text(decision.reason, 500)) &&
    Array.isArray(decision.evidenceRefs) && decision.evidenceRefs.some(ref => Boolean(text(ref, 240)));
}

export function evaluateSourceRights(source, { now = Date.now(), probeResult = null } = {}) {
  const deny = (status, reason) => ({
    status, rightsStatus: status, quarantine: true, metadataQueueEligible: false,
    catalogWriteEnabled: false, playbackEnabled: false, reason
  });
  if (!isObject(source)) return deny("PENDING_REVIEW", "invalid_source_record");
  if (manualDecisionIs(source.manualReview, "REJECTED")) return deny("REJECTED", "manual_rejection");
  if (probeResult?.authorized === true && probeResult?.officialDocsVerified === true && probeResult?.timedOut === true) {
    return deny("UPSTREAM_UNAVAILABLE", "authorized_read_only_probe_timeout");
  }
  if (probeResult?.authorized === true && probeResult?.officialDocsVerified === true && probeResult?.schemaMatches === false) {
    return deny("PENDING_REVIEW", "documented_schema_mismatch");
  }

  const expiry = Date.parse(source.licenseExpiresAt);
  if (Number.isFinite(expiry) && expiry <= now) return deny("REJECTED", "rights_expired");
  const evidenceUrl = safeHttpsUrl(source.rightsEvidenceUrl);
  const rightsHolder = text(source.rightsHolder, 180);
  const licenseReference = text(source.licenseReference, 240);
  const territories = Array.isArray(source.territories) ? unique(source.territories.map(v => text(v, 16).toUpperCase()).filter(Boolean)) : [];
  const scopes = Array.isArray(source.permittedScopes) ? unique(source.permittedScopes.filter(v => RIGHTS_SCOPES.has(v))) : [];
  const apiDocsUrl = safeHttpsUrl(source.apiDocsUrl);
  const needsApiDocs = classifySourceUrl(source.sourceUrl || "") === "applecms_api_candidate";
  const evidenceComplete = Boolean(evidenceUrl && rightsHolder && licenseReference && territories.length && scopes.length &&
    Number.isFinite(expiry) && expiry > now && source.providerRightsVerified === true &&
    (!needsApiDocs || (apiDocsUrl && source.officialApiDocsVerified === true)));
  if (!evidenceComplete) return deny("PENDING_REVIEW", "rights_or_official_documentation_incomplete");
  if (!manualDecisionIs(source.manualReview, "APPROVED")) return deny("PENDING_REVIEW", "manual_approval_required");
  if (scopes.every(scope => scope === "metadata")) {
    return {
      status: "METADATA_ONLY", rightsStatus: "APPROVED_METADATA_ONLY", quarantine: false,
      metadataQueueEligible: true, catalogWriteEnabled: false, playbackEnabled: false,
      reason: "metadata_license_verified_manual_review"
    };
  }
  return {
    status: "APPROVED", rightsStatus: "APPROVED", quarantine: false,
    metadataQueueEligible: true, catalogWriteEnabled: false, playbackEnabled: false,
    reason: "provider_rights_approved_playback_still_requires_per_video_approval"
  };
}

export function evaluateVideoRights(video, { now = Date.now() } = {}) {
  const deny = (status, reason) => ({
    status, rightsStatus: status, quarantine: true, videoRightsVerified: false,
    playbackEnabled: false, reason
  });
  if (!isObject(video)) return deny("PENDING_REVIEW", "invalid_video_record");
  if (manualDecisionIs(video.manualReview, "REJECTED")) return deny("REJECTED", "manual_rejection");
  const expiry = Date.parse(video.licenseExpiresAt);
  if (Number.isFinite(expiry) && expiry <= now) return deny("REJECTED", "video_rights_expired");
  const sourceUrl = safeHttpsUrl(video.sourceUrl);
  const evidenceUrl = safeHttpsUrl(video.rightsEvidenceUrl);
  const sourceContentId = text(video.sourceContentId, 180);
  const rightsHolder = text(video.rightsHolder, 180);
  const licenseReference = text(video.licenseReference, 240);
  const territories = Array.isArray(video.territories) ? unique(video.territories.map(v => text(v, 16).toUpperCase()).filter(Boolean)) : [];
  const scopes = Array.isArray(video.permittedScopes) ? unique(video.permittedScopes.filter(v => RIGHTS_SCOPES.has(v))) : [];
  const complete = Boolean(sourceContentId && sourceUrl && evidenceUrl && rightsHolder && licenseReference &&
    territories.length && scopes.length && Number.isFinite(expiry) && expiry > now &&
    video.provenanceVerified === true && video.performerAgeVerified === true &&
    video.performerConsentVerified === true);
  if (!complete) return deny("PENDING_REVIEW", "per_video_rights_or_provenance_incomplete");
  if (!manualDecisionIs(video.manualReview, "APPROVED")) return deny("PENDING_REVIEW", "per_video_manual_approval_required");
  if (scopes.every(scope => scope === "metadata")) {
    return {
      status:"METADATA_ONLY", rightsStatus:"APPROVED_METADATA_ONLY", quarantine:false,
      videoRightsVerified:true, playbackEnabled:false, reason:"video_metadata_only_license",
      sourceContentId, sourceUrl, rightsHolder, licenseReference, rightsEvidenceUrl:evidenceUrl,
      territories, licenseExpiresAt:video.licenseExpiresAt, permittedScopes:scopes,
      provenanceVerified:true, performerAgeVerified:true, performerConsentVerified:true,
      manualReview:video.manualReview
    };
  }
  return {
    status:"APPROVED", rightsStatus:"APPROVED", quarantine:false,
    videoRightsVerified:true, playbackEnabled:false, reason:"per_video_rights_approved",
    sourceContentId, sourceUrl, rightsHolder, licenseReference, rightsEvidenceUrl:evidenceUrl,
    territories, licenseExpiresAt:video.licenseExpiresAt, permittedScopes:scopes,
    provenanceVerified:true, performerAgeVerified:true, performerConsentVerified:true,
    manualReview:video.manualReview
  };
}

export function validateMediaHostAllowlist(candidateUrl, allowlist) {
  let host;
  try {
    const url = new URL(candidateUrl);
    if (url.protocol !== "https:" || url.username || url.password) return false;
    host = url.hostname.toLowerCase();
  } catch { return false; }
  if (!Array.isArray(allowlist) || !allowlist.length) return false;
  const hosts = allowlist.map(value => text(value, 253).toLowerCase());
  if (hosts.some(value => !value || value.includes("*") || value.includes("/") || value.includes(":"))) return false;
  return hosts.includes(host);
}

export function canEnablePlayback({ provider, video, use, territory, now = Date.now() }) {
  if (!isObject(provider) || !isObject(video)) return false;
  if (provider.status !== "APPROVED" || provider.providerRightsVerified !== true ||
      video.status !== "APPROVED" || video.videoRightsVerified !== true) return false;
  if (!Number.isFinite(Date.parse(provider.licenseExpiresAt)) || Date.parse(provider.licenseExpiresAt) <= now) return false;
  if (!Number.isFinite(Date.parse(video.licenseExpiresAt)) || Date.parse(video.licenseExpiresAt) <= now) return false;
  if (!Array.isArray(provider.permittedScopes) || !provider.permittedScopes.includes(use)) return false;
  if (!Array.isArray(video.permittedScopes) || !video.permittedScopes.includes(use)) return false;
  const region = text(territory, 16).toUpperCase();
  const providerRegions = Array.isArray(provider.territories) ? provider.territories : [];
  const videoRegions = Array.isArray(video.territories) ? video.territories : [];
  return Boolean(region && (providerRegions.includes("GLOBAL") || providerRegions.includes(region)) &&
    (videoRegions.includes("GLOBAL") || videoRegions.includes(region)) &&
    Boolean(text(video.sourceContentId, 180)) &&
    Boolean(safeHttpsUrl(video.sourceUrl)) &&
    Boolean(text(video.rightsHolder, 180)) &&
    Boolean(text(video.licenseReference, 240)) &&
    Boolean(safeHttpsUrl(video.rightsEvidenceUrl)) &&
    video.provenanceVerified === true && video.performerAgeVerified === true &&
    video.performerConsentVerified === true &&
    manualDecisionIs(provider.manualReview, "APPROVED") &&
    manualDecisionIs(video.manualReview, "APPROVED"));
}

export function redactDiagnostic(value) {
  return String(value ?? "")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/((?:api[_-]?key|access[_-]?key|access[_-]?token|key|token|secret|credential|signature|sig|x-amz-signature|x-amz-credential|password|passwd|cookie|authorization)\s*[:=]\s*)[^\s&,;]+/gi, "$1[REDACTED]")
    .replace(/((?:cookie|set-cookie|authorization)\s*:\s*)[^\r\n]+/gi, "$1[REDACTED]");
}

export function classifyProbeOutcome({ authorized = false, officialDocsVerified = false, timedOut = false, schemaMatches = null } = {}) {
  if (!authorized || !officialDocsVerified) return { status: "PENDING_REVIEW", reason: "official_docs_and_authorization_required" };
  if (timedOut) return { status: "UPSTREAM_UNAVAILABLE", reason: "authorized_read_only_probe_timeout" };
  if (schemaMatches === false) return { status: "PENDING_REVIEW", reason: "documented_schema_mismatch" };
  if (schemaMatches === true) return { status: "PENDING_REVIEW", reason: "technical_check_passed_rights_review_still_required" };
  return { status: "PENDING_REVIEW", reason: "probe_result_incomplete" };
}

export function createAuditEntry({ sourceId, action, actor, at = new Date().toISOString(), reason, status, evidenceRefs = [] }) {
  return {
    sourceId: text(sourceId, 100),
    action: text(action, 60),
    actor: text(actor, 120),
    at: Number.isFinite(Date.parse(at)) ? new Date(at).toISOString() : "",
    reason: text(reason, 500),
    status: ["PENDING_REVIEW", "METADATA_ONLY", "APPROVED", "REJECTED", "UPSTREAM_UNAVAILABLE"].includes(status) ? status : "PENDING_REVIEW",
    evidenceRefs: Array.isArray(evidenceRefs) ? unique(evidenceRefs.map(v => redactDiagnostic(text(v, 160))).filter(Boolean)) : []
  };
}

async function cli() {
  const file = process.argv[2];
  if (!file) {
    process.stderr.write("Usage: node scripts/source-intake/validate.mjs <input.json|input.csv|input.txt>\n");
    process.exitCode = 2;
    return;
  }
  try {
    const input = await readFile(file, "utf8");
    const result = validateBatch(input);
    process.stdout.write(JSON.stringify({
      acceptedCandidates: result.records.length,
      websiteCandidates: result.groups.website.length,
      appleCmsCandidates: result.groups.applecms.length,
      duplicates: result.duplicates.length,
      rejectedRows: result.errors.length,
      networkRequests: result.networkRequests,
      errors: result.errors
    }, null, 2) + "\n");
    if (result.errors.length) process.exitCode = 1;
  } catch {
    process.stderr.write("Unable to read intake file. File contents are not logged.\n");
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await cli();
