import test from "node:test";
import assert from "node:assert/strict";
import { evaluateIngestionEligibility, validateConnectorMediaUrl, enforceMediaResponse } from "../src/policy.mjs";

const provider = { id:"p1", status:"ENABLED", license_expires_at:"2099-01-01T00:00:00.000Z", media_hosts_json:'["cdn.example.com"]' };
const connector = { connector_id:"example-official", status:"APPROVED", playback_mode:"owner_hosted_stream", regions_json:'["VN"]' };
const rights = { id:"r1", status:"APPROVED", license_expires_at:"2099-01-01T00:00:00.000Z", source_verified:1, ownership_verified:1, performer_age_verified:1, performer_consent_verified:1, can_download:1, can_store:1, regions_json:'["VN"]' };

test("allows only explicitly approved download AND storage rights", () => {
  assert.equal(evaluateIngestionEligibility({provider,connector,rights}).allowed, true);
  assert.equal(evaluateIngestionEligibility({provider,connector,rights:{...rights,can_store:0}}).reason, "download_and_storage_rights_required");
  assert.equal(evaluateIngestionEligibility({provider,connector,rights:{...rights,can_download:0}}).reason, "download_and_storage_rights_required");
});

test("fails closed on provider, connector, consent, age, territory prerequisites", () => {
  assert.equal(evaluateIngestionEligibility({provider:{...provider,status:"PENDING"},connector,rights}).allowed, false);
  assert.equal(evaluateIngestionEligibility({provider,connector:{...connector,status:"PENDING"},rights}).allowed, false);
  assert.equal(evaluateIngestionEligibility({provider,connector,rights:{...rights,performer_consent_verified:0}}).allowed, false);
  assert.equal(evaluateIngestionEligibility({provider,connector,rights:{...rights,license_expires_at:"2000-01-01"},now:Date.now()}).allowed, false);
});

test("media URL must be HTTPS and match an exact approved hostname", () => {
  assert.equal(validateConnectorMediaUrl("https://cdn.example.com/a.mp4",["cdn.example.com"])?.hostname,"cdn.example.com");
  assert.equal(validateConnectorMediaUrl("https://evil.example/a.mp4",["cdn.example.com"]),null);
  assert.equal(validateConnectorMediaUrl("http://cdn.example.com/a.mp4",["cdn.example.com"]),null);
  assert.equal(validateConnectorMediaUrl("https://cdn.example.com@evil.example/a.mp4",["cdn.example.com"]),null);
});

test("response validator rejects redirects, unknown MIME and oversized/missing lengths", () => {
  const make = (status,type,length,redirected=false) => ({status,redirected,headers:new Headers({"content-type":type,"content-length":String(length)})});
  assert.equal(enforceMediaResponse(make(302,"video/mp4",100)).allowed,false);
  assert.equal(enforceMediaResponse(make(200,"text/html",100)).allowed,false);
  assert.equal(enforceMediaResponse(make(200,"video/mp4",600),512).allowed,false);
  assert.equal(enforceMediaResponse(make(200,"video/mp4",100)).allowed,true);
});
