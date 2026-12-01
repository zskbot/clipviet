import test from "node:test";
import assert from "node:assert/strict";
import { validateImport } from "../scripts/video-rights-importer.mjs";

const complete = {
  video_id: "v-001", provider_id: "licensed-source", title: "Licensed title",
  creator: "Creator", source_content_id: "source-001",
  source_url: "https://source.example/video/1",
  rights_holder: "Rights holder", license_reference: "LICENSE-001",
  evidence_url: "https://rights.example/evidence/1",
  documentation_url: "https://rights.example/license/1",
  expires_at: "2099-01-01T00:00:00.000Z",
  territories: "VN", permitted_uses: "metadata_only", source_verified: "true",\n  ownership_verified: "true", performer_age_verified: "true", performer_consent_verified: "true"
};

test("complete evidence package is only queued for human review, never auto-published", () => {
  const report = validateImport({ videos: [complete] }, Date.parse("2026-12-01T00:00:00Z"));
  assert.equal(report.records[0].status, "READY_FOR_HUMAN_REVIEW");
  assert.equal(report.records[0].publication.catalogImport, false);
  assert.equal(report.records[0].publication.playback, false);
  assert.equal(report.summary.readyForHumanReview, 1);
});

test("missing evidence remains pending and cannot be imported", () => {
  const row = { ...complete, evidence_url: "" };
  const report = validateImport([row], Date.parse("2026-12-01T00:00:00Z"));
  assert.equal(report.records[0].status, "PENDING_REVIEW");
  assert.ok(report.records[0].errors.includes("MISSING_EVIDENCE_URL"));
  assert.equal(report.records[0].publication.publicListing, false);
});

test("expired license is pending", () => {
  const report = validateImport([{ ...complete, expires_at: "2020-01-01T00:00:00Z" }], Date.parse("2026-12-01T00:00:00Z"));
  assert.ok(report.records[0].errors.includes("RIGHTS_EXPIRED_OR_INVALID"));
  assert.equal(report.records[0].status, "PENDING_REVIEW");
});

test("media and download URLs are rejected from metadata import", () => {
  const report = validateImport([{ ...complete, video_url: "https://cdn.example/video.mp4" }], Date.parse("2026-12-01T00:00:00Z"));
  assert.ok(report.records[0].errors.includes("MEDIA_URL_FIELD_NOT_ACCEPTED"));
  assert.equal(report.records[0].publication.playback, false);
});

test("duplicate provider/video identifiers are rejected", () => {
  const report = validateImport([complete, complete], Date.parse("2026-12-01T00:00:00Z"));
  assert.equal(report.records[1].status, "REJECTED");
  assert.ok(report.records[1].errors.includes("DUPLICATE_PROVIDER_VIDEO_ID"));
});

test("territory and permitted-use constraints are enforced", () => {
  const report = validateImport([{ ...complete, territories: "US", permitted_uses: "internal" }], Date.parse("2026-12-01T00:00:00Z"));
  assert.ok(report.records[0].errors.includes("TERRITORY_NOT_SUPPORTED_FOR_VN"));
  assert.ok(report.records[0].errors.includes("METADATA_USE_NOT_GRANTED"));
});
