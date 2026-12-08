import test from "node:test";
import assert from "node:assert/strict";
import { safeProviderId, safeVideoId, safeHttpsUrl, rightsAllowIngest } from "./index.mjs";

test("only registered provider identifiers are accepted", () => {
  assert.equal(safeProviderId("souavzy"), "souavzy");
  assert.equal(safeProviderId("https://evil.example"), null);
  assert.equal(safeProviderId("../apiyutu"), null);
});

test("video IDs are numeric and bounded", () => {
  assert.equal(safeVideoId("12345"), "12345");
  assert.equal(safeVideoId("1/../../x"), null);
  assert.equal(safeVideoId(""), null);
});

test("media URL must be HTTPS and match an exact approved host or subdomain", () => {
  assert.equal(safeHttpsUrl("https://cdn.example.com/v.mp4", ["cdn.example.com"])?.hostname, "cdn.example.com");
  assert.equal(safeHttpsUrl("https://cdn.example.com/v.mp4", ["example.com"]), null);
  assert.equal(safeHttpsUrl("https://example.com.evil.test/v.mp4", ["example.com"]), null);
  assert.equal(safeHttpsUrl("http://cdn.example.com/v.mp4", ["example.com"]), null);
  assert.equal(safeHttpsUrl("https://127.0.0.1/v.mp4", ["127.0.0.1"]), null);
  assert.equal(safeHttpsUrl("https://cdn.example.com/v.mp4", []), null);
});

test("ingestion requires approved, unexpired, independent rights and verification flags", () => {
  const approved = {
    status: "APPROVED", can_stream: 0, can_download: 1, can_store: 1,
    performer_age_verified: 1, performer_consent_verified: 1, distribution_rights_verified: 1,
    expires_at: new Date(Date.now() + 86400000).toISOString()
  };
  assert.equal(rightsAllowIngest(approved), true, "download + storage rights do not require stream rights");
  assert.equal(rightsAllowIngest({ ...approved, can_download: 0 }), false);
  assert.equal(rightsAllowIngest({ ...approved, can_store: 0 }), false);
  assert.equal(rightsAllowIngest({ ...approved, performer_consent_verified: 0 }), false);
  assert.equal(rightsAllowIngest({ ...approved, status: "QUARANTINED" }), false);
  assert.equal(rightsAllowIngest({ ...approved, expires_at: new Date(Date.now() - 1000).toISOString() }), false);
});
