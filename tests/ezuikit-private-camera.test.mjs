import test from "node:test";
import assert from "node:assert/strict";
import { buildEzOpenUrl, isAllowedOrigin, parseSessionInput } from "../workers/ezuikit-private-camera/src/index.mjs";

test("EZVIZ camera URL is built from fixed device metadata", () => {
  assert.equal(buildEzOpenUrl("abc123456", "1", false), "ezopen://open.ys7.com/ABC123456/1.live");
  assert.equal(buildEzOpenUrl("abc123456", 2, true), "ezopen://open.ys7.com/ABC123456/2.hd.live");
  assert.equal(buildEzOpenUrl("abc123456", 0, false), "");
  assert.equal(buildEzOpenUrl("bad/serial", 1, false), "");
});

test("only private live preview is accepted", () => {
  assert.deepEqual(parseSessionInput({ mode: "live", hd: true }), { data: { mode: "live", hd: true } });
  assert.deepEqual(parseSessionInput({}), { data: { mode: "live", hd: false } });
  assert.match(parseSessionInput({ mode: "recording" }).error, /Only live/);
  assert.match(parseSessionInput([]).error, /JSON object/);
});

test("camera CORS requires an exact HTTPS origin allowlist match", () => {
  const env = { CAMERA_ALLOWED_ORIGINS: "https://preview.example.pages.dev, https://staging.example.pages.dev" };
  assert.equal(isAllowedOrigin("https://preview.example.pages.dev", env), true);
  assert.equal(isAllowedOrigin("http://preview.example.pages.dev", env), false);
  assert.equal(isAllowedOrigin("https://preview.example.pages.dev.evil.test", env), false);
  assert.equal(isAllowedOrigin("https://preview.example.pages.dev/", env), false);
  assert.equal(isAllowedOrigin("null", env), false);
});
