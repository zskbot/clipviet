# ClipViet private EZVIZ camera connector (Preview scaffold)

This is an isolated Cloudflare Worker for a **private, owner-authorized camera**. It is not a public video provider, catalog importer, or surveillance feed. The Preview Worker has been uploaded to Cloudflare with no secrets, device variables, Access audience, or allowed origins configured; the session route therefore remains fail-closed.

## Security model

- The Worker holds `EZVIZ_APP_KEY` and `EZVIZ_APP_SECRET`; neither belongs in the browser, Git, Pages variables, or a public API response.
- Every `POST /api/session` request must carry a valid Cloudflare Access JWT from the configured team, audience, and dedicated `CAMERA_ACCESS_GROUP_ID`.
- CORS accepts only exact HTTPS origins in `CAMERA_ALLOWED_ORIGINS`.
- Device serial and channel are fixed in Worker configuration. The browser cannot select arbitrary devices.
- The Worker requests an EZVIZ access token only after authorization and returns it to the authorized browser because EZUIKit requires `accessToken` during player initialization.
- EZVIZ documents a **7-day access-token lifetime**. The token is therefore a bearer credential visible to the authorized browser for that lifetime; protect the camera account with least-privilege device sharing, restrict the Access group, and never log or persist the token.
- The Worker reuses an unexpired access token only in ephemeral isolate memory to avoid unnecessary token API calls; no D1/KV persistence, logs, public listing, recording export, or catalog import is implemented.
- Only live preview is enabled in this scaffold. Recording playback, PTZ, audio talk, snapshots, and download are intentionally out of scope.
- The Worker returns `Cache-Control: no-store` and generic provider errors to avoid leaking secrets or upstream response details.

## Configure later (not deployed by this commit)

1. Create a dedicated Cloudflare Access application for the Worker hostname and restrict it to a dedicated group. Copy its audience tag and team domain.
2. Copy `wrangler.example.toml` to `wrangler.toml` in a private working copy and replace the exact Preview origin, device serial, channel, and the correct regional API/SDK domains.
3. Set secrets with the Cloudflare dashboard or Wrangler secret fields:
   - `EZVIZ_APP_KEY`
   - `EZVIZ_APP_SECRET`
   - `ACCESS_TEAM_DOMAIN`
   - `ACCESS_AUD`
   - `CAMERA_ACCESS_GROUP_ID`
4. Deploy only to a new Preview Worker after the Access policy is active. Do not attach a production hostname or add this device to the public catalog.
5. Test with an owner-controlled device and revoke the EZVIZ app credentials if access is no longer needed.

## API contract

- `GET /health`: non-sensitive scaffold status.
- `POST /api/session`: Cloudflare Access protected; body `{"mode":"live","hd":false}`; returns a short response containing the EZUIKit URL, access token, token expiry, and SDK region domain. The upstream access token itself remains valid for the lifetime returned by EZVIZ (documented as seven days).

The SDK must be initialized client-side only after the user opens the private camera page. Do not place the returned token in localStorage, sessionStorage, URL query parameters, analytics, or application logs.

## Free-tier scope

The Worker uses only standard Workers fetch/crypto APIs and no paid service or database binding. Confirm the current Cloudflare Free plan limits before deploying. Current Preview Worker: https://clipviet-ezuikit-private-camera-preview.huynhthuongg2505-f9b.workers.dev. The Cloudflare API confirms the script upload and workers.dev enablement; direct HTTP smoke testing was blocked in this execution environment, so live endpoint behavior is not yet independently verified. No Production hostname is attached.
