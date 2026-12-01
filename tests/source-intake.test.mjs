import test from "node:test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import {
  normalizeCandidateUrl, classifySourceUrl, parseCandidateInput, validateBatch,
  evaluateSourceRights, evaluateVideoRights, validateMediaHostAllowlist, canEnablePlayback,
  redactDiagnostic, classifyProbeOutcome, createAuditEntry
} from "../scripts/source-intake/validate.mjs";

const approvedDecision = {
  status: "APPROVED", reviewer: "legal-reviewer", reviewedAt: "2026-11-30T10:00:00Z",
  reason: "Verified against signed license", evidenceRefs: ["case:license-001"]
};
const providerRights = {
  sourceUrl: "https://api.example.com/api.php/provide/vod/",
  apiDocsUrl: "https://docs.example.com/api",
  officialApiDocsVerified: true,
  providerRightsVerified: true,
  rightsHolder: "Example Rights Ltd",
  licenseReference: "LIC-001",
  rightsEvidenceUrl: "https://example.com/evidence/LIC-001",
  territories: ["VN"],
  licenseExpiresAt: "2099-01-01T00:00:00Z",
  permittedScopes: ["metadata"],
  manualReview: approvedDecision
};

test("normalizes safe URLs and rejects malformed or credential-bearing URLs", () => {
  assert.equal(normalizeCandidateUrl("HTTPS://Example.COM:443/path#section").url, "https://example.com/path");
  assert.equal(normalizeCandidateUrl("not a url").error, "malformed_url");
  assert.equal(normalizeCandidateUrl("https://user:pass@example.com").error, "url_credentials_forbidden");
  assert.equal(normalizeCandidateUrl("https://example.com/video.m3u8").error, "private_or_direct_media_url_forbidden");
  assert.equal(normalizeCandidateUrl("https://example.com/?token=secret").error, "secret_or_signed_url_forbidden");
});

test("classifies AppleCMS only from explicit documented URL shape", () => {
  assert.equal(classifySourceUrl("https://api.example.com/api.php/provide/vod/"), "applecms_api_candidate");
  assert.equal(classifySourceUrl("https://example.com/category"), "website_candidate");
});

test("parses text, JSON and CSV without network access", () => {
  assert.equal(parseCandidateInput("https://a.example\nhttps://b.example").items.length, 2);
  assert.equal(parseCandidateInput(JSON.stringify({sources:[{url:"https://a.example"}]})).items.length, 1);
  assert.equal(parseCandidateInput("url,auth_mode\nhttps://a.example,none").items.length, 1);
  assert.equal(parseCandidateInput("url,auth_mode\n").error, "csv_requires_header_and_rows");
});

test("deduplicates normalized URLs and reports malformed/secret records without echoing values", () => {
  const result = validateBatch([
    {url:"HTTPS://Example.COM:443/catalog#x"},
    {url:"https://example.com/catalog"},
    {url:"bad url"},
    {url:"https://safe.example", api_key:"do-not-log"}
  ]);
  assert.equal(result.records.length, 1);
  assert.equal(result.duplicates.length, 1);
  assert.deepEqual(result.errors.map(e => e.code), ["malformed_url", "secret_material_detected"]);
  assert.equal(result.networkRequests, 0);
});

test("missing rights remain quarantined and playback-off", () => {
  const result = evaluateSourceRights({sourceUrl:"https://api.example.com/api.php/provide/vod/"});
  assert.equal(result.status, "PENDING_REVIEW");
  assert.equal(result.quarantine, true);
  assert.equal(result.playbackEnabled, false);
});

test("expired rights are rejected and quarantined", () => {
  const result = evaluateSourceRights({...providerRights, licenseExpiresAt:"2020-01-01T00:00:00Z"}, {now:Date.parse("2026-12-01T00:00:00Z")});
  assert.equal(result.status, "REJECTED");
  assert.equal(result.quarantine, true);
  assert.equal(result.playbackEnabled, false);
});

test("verified metadata-only license enters review queue but never enables playback or catalog writes", () => {
  const result = evaluateSourceRights(providerRights, {now:Date.parse("2026-12-01T00:00:00Z")});
  assert.equal(result.status, "METADATA_ONLY");
  assert.equal(result.metadataQueueEligible, true);
  assert.equal(result.catalogWriteEnabled, false);
  assert.equal(result.playbackEnabled, false);
});

test("distribution approval is provider-level only; each video needs its own evidence and legal approval", () => {
  const providerInput = {...providerRights, url:providerRights.sourceUrl, permittedScopes:["official_embed"]};
  const intakeProvider = validateBatch([providerInput]).records[0];
  assert.equal(intakeProvider.status, "PENDING_REVIEW");
  assert.equal(intakeProvider.providerRightsVerified, false);
  assert.equal(intakeProvider.officialApiDocsVerified, false);
  assert.equal(intakeProvider.manualReview, null);
  // The pure evaluator is exercised with a trusted review object; imported intake
  // records above cannot carry that trust into the approval path.
  const providerDecision = evaluateSourceRights(providerInput, {now:Date.parse("2026-12-01T00:00:00Z")});
  assert.equal(providerDecision.status, "APPROVED");
  const provider = {...providerInput, ...providerDecision};
  const videoInput = {
    sourceContentId:"asset-001",
    sourceUrl:"https://cdn.example.com/video/asset-001",
    rightsHolder:"Example Rights Ltd",
    licenseReference:"VIDEO-LIC-001",
    rightsEvidenceUrl:"https://example.com/evidence/VIDEO-LIC-001",
    territories:["VN"],
    licenseExpiresAt:"2099-01-01T00:00:00Z",
    permittedScopes:["official_embed"],
    provenanceVerified:true,
    performerAgeVerified:true,
    performerConsentVerified:true,
    manualReview:approvedDecision
  };
  const video = {...videoInput, ...evaluateVideoRights(videoInput)};
  assert.equal(video.status, "APPROVED");
  assert.equal(video.videoRightsVerified, true);
  assert.equal(canEnablePlayback({provider,video:{...video,status:"PENDING_REVIEW"},use:"official_embed",territory:"VN"}), false);
  assert.equal(canEnablePlayback({provider,video,use:"official_embed",territory:"VN"}), true);
  assert.equal(evaluateVideoRights({...videoInput, performerConsentVerified:false}).status, "PENDING_REVIEW");
  assert.equal(evaluateVideoRights({...videoInput, licenseExpiresAt:"2020-01-01T00:00:00Z"},{now:Date.parse("2026-12-01T00:00:00Z")}).status, "REJECTED");
});

test("media host allowlist uses exact hosts and rejects wildcard entries", () => {
  assert.equal(validateMediaHostAllowlist("https://cdn.example.com/video", ["cdn.example.com"]), true);
  assert.equal(validateMediaHostAllowlist("https://sub.cdn.example.com/video", ["cdn.example.com"]), false);
  assert.equal(validateMediaHostAllowlist("https://cdn.example.com/video", ["*.example.com"]), false);
});

test("diagnostics redact bearer tokens, cookies and secret assignments", () => {
  const output = redactDiagnostic("Authorization: Bearer abc123 token=xyz cookie: sid=secret key=private-key");
  assert.doesNotMatch(output, /abc123|xyz|sid=secret|private-key/);
  assert.match(output, /REDACTED/);
});

test("upstream timeout/schema mismatch are represented only for authorized official read-only probes", () => {
  assert.equal(classifyProbeOutcome({timedOut:true}).status, "PENDING_REVIEW");
  assert.equal(classifyProbeOutcome({authorized:true,officialDocsVerified:true,timedOut:true}).status, "UPSTREAM_UNAVAILABLE");
  assert.equal(classifyProbeOutcome({authorized:true,officialDocsVerified:true,schemaMatches:false}).reason, "documented_schema_mismatch");
});

test("audit entries retain decision evidence references without arbitrary payloads", () => {
  const entry = createAuditEntry({sourceId:"src-1",action:"rights_review",actor:"reviewer",reason:"Evidence checked",status:"APPROVED",evidenceRefs:["case:1","case:1","https://evidence.example/doc?token=do-not-leak","https://evidence.example/doc?key=do-not-leak"]});
  assert.deepEqual(entry.evidenceRefs, ["case:1","https://evidence.example/doc?token=[REDACTED]","https://evidence.example/doc?key=[REDACTED]"]);
  assert.equal(entry.status, "APPROVED");
  assert.equal("token" in entry, false);
});

test("intake cannot self-assert provider verification or manual approval", () => {
  const result = validateBatch([{
    url: providerRights.sourceUrl,
    apiDocsUrl: providerRights.apiDocsUrl,
    officialApiDocsVerified: true,
    providerRightsVerified: true,
    rightsHolder: providerRights.rightsHolder,
    licenseReference: providerRights.licenseReference,
    rightsEvidenceUrl: providerRights.rightsEvidenceUrl,
    territories: providerRights.territories,
    licenseExpiresAt: providerRights.licenseExpiresAt,
    permittedScopes: ["metadata"],
    manualReview: approvedDecision,
    authMode: "API key"
  }]);
  const [record] = result.records;
  assert.equal(record.status, "PENDING_REVIEW");
  assert.equal(record.metadataQueueEligible, false);
  assert.equal(record.providerRightsVerified, false);
  assert.equal(record.officialApiDocsVerified, false);
  assert.equal(record.manualReview, null);
  assert.equal(record.evidence.rightsHolder, "Example Rights Ltd");
  assert.equal(record.evidence.territories[0], "VN");
  assert.equal(record.authMode, "API_KEY");
  assert.equal(record.catalogWriteEnabled, false);
  assert.equal(record.playbackEnabled, false);
});

test("rejects camelCase API secrets before any record can be emitted", () => {
  const result = validateBatch([{url:"https://api.example.com", apiKey:"never-store-this"}]);
  assert.equal(result.records.length, 0);
  assert.equal(result.errors[0].code, "secret_material_detected");
  const endpointSecret = validateBatch([{url:"https://api.example.com",catalogEndpoint:"/api/list?key=private"}]);
  assert.equal(endpointSecret.records.length, 0);
  assert.equal(endpointSecret.errors[0].code, "secret_material_detected");
});

test("media host allowlist rejects non-HTTPS and credential-bearing URLs", () => {
  assert.equal(validateMediaHostAllowlist("http://cdn.example.com/video", ["cdn.example.com"]), false);
  assert.equal(validateMediaHostAllowlist("https://user:pass@cdn.example.com/video", ["cdn.example.com"]), false);
});

test("seed candidate manifest contains only pending, quarantined sources and no playback", async () => {
  const manifest = JSON.parse(await readFile(new URL("../data/source-intake/candidates.json", import.meta.url), "utf8"));
  assert.equal(manifest.summary.inputCount, 31);
  assert.equal(manifest.summary.websiteCandidates, 26);
  assert.equal(manifest.summary.appleCmsApiCandidates, 5);
  assert.equal(manifest.records.length, 31);
  assert.ok(manifest.records.every(record =>
    record.status === "PENDING_REVIEW" &&
    record.rightsStatus === "PENDING_REVIEW" &&
    record.quarantine === true &&
    record.catalogWriteEnabled === false &&
    record.playbackEnabled === false
  ));
});
