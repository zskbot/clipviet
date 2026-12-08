# EZVIZ private camera connector — ClipViet Preview

## Scope

Connect one camera owned or explicitly administered by the ClipViet operator. This is a private camera view, not a public video source. The device must never appear in the public catalog or be indexed by search.

## SDK facts

The maintained EZUIKit npm repository documents the `ezuikit-js` package and requires both an EZOPEN URL and an `accessToken` to initialize the player. The official EZVIZ token API accepts `appKey` and `appSecret`; the returned access token is valid for seven days. The SDK README lists a Vietnam service domain, `https://ivnopen.ezvizlife.com`, and says the SDK's `env.domain` must match the account's region.

## Implemented in this Preview source branch

- Isolated Worker scaffold: `workers/ezuikit-private-camera/src/index.mjs`.
- Cloudflare Access JWT verification (team issuer, audience, expiry, and dedicated group membership).
- Exact HTTPS CORS origin allowlist.
- Fixed device serial/channel from Worker variables; browser cannot submit a device serial.
- Server-side token exchange; app secret never leaves Worker.
- `Cache-Control: no-store`; no D1 storage, token persistence, logs, catalog import, or public endpoints for camera content.
- Only live preview is allowed. Recording, PTZ, audio talk, snapshots, and export are not implemented.
- The isolated Preview Worker has been uploaded to Cloudflare and its workers.dev subdomain enabled. No EZVIZ secrets, device variables, Access audience, or allowed origins are configured, so the session endpoint remains fail-closed. Direct HTTP smoke testing could not be completed from this execution environment.

## Remaining activation requirements

The owner must provide their own EZVIZ Open Platform app credentials and authorize one device. Configure the dedicated Cloudflare Access app/group, exact Preview origin, regional API endpoint, regional SDK domain, device serial, and channel. Do not paste secrets into chat or commit them. Use Cloudflare Worker secrets.

The SDK requires the access token in the browser. This means an authorized browser session can inspect/copy that bearer token while it is valid. The connector therefore requires a narrowly scoped Access group and an EZVIZ app/device account dedicated to this integration. EZVIZ documents a seven-day token lifetime; this is not a one-time browser token.

## Acceptance checks

1. Anonymous request to `POST /api/session` is rejected.
2. Valid Access JWT outside the camera group is rejected.
3. Non-allowlisted or non-HTTPS Origin is rejected.
4. Request body cannot choose a different device or request recording.
5. Worker exchanges app credentials only server-side and returns a no-store response.
6. Browser initializes EZUIKit only after a user opens the private camera page.
7. Camera preview remains private and is not added to `site/providers.json` as a public video source.

## Free-tier / deployment policy

This scaffold uses standard Cloudflare Worker APIs without a database. It has not been deployed. Verify current Cloudflare Free plan limits and the EZVIZ account/API terms before activation. Preview Worker URL: https://clipviet-ezuikit-private-camera-preview.huynhthuongg2505-f9b.workers.dev. No Production hostname, DNS change, or main-branch edit is part of this work.
