# Universal Video Source — Preview

## Selected mode
- Player: unified ClipViet player shell.
- Access: authorized sources only.
- Deployment: Cloudflare Pages Preview only.
- Production, DNS and custom domains: unchanged.

## Supported URL classes
- Direct HTTPS MP4/WebM/M4V/MOV: HTML5 video.
- Direct HTTPS M3U8: native HLS where supported; a follow-up HLS.js adapter is required for browsers without native HLS.
- YouTube, Vimeo and Dailymotion single-video URLs: official embed URL in the unified player shell.
- Telegram links: recognized but marked authorization-required. Private groups/channels require a bot/account with access and cannot be enumerated from an arbitrary invite URL.
- Other websites: connector-required. There is no safe universal extractor for every website.

## Access and safety
Adding a source requires an explicit source-level attestation that the user has access and playback/distribution permission. This avoids per-video manual approval for an already authorized source, but does not bypass login, paywalls, DRM, private group membership, platform terms, or missing rights. Credentials and signed URL query tokens are rejected from source URLs; do not put tokens in the browser URL.

The resolver does not fetch arbitrary user-provided pages server-side, which prevents SSRF and avoids pretending that a page URL is a media URL. Unsupported sources remain visible with their connector status and are not played.

## Storage
Preview source metadata is stored in the dedicated \`UNIVERSAL_SOURCES\` KV binding. The binding is configured for the Preview environment only. Production has no binding from this change.

## API
- \`GET /api/sources\` — list Preview sources and counts.
- \`POST /api/sources\` — add a URL after source-level authorization attestation.
- \`GET /api/sources/:id/play\` — return a unified player descriptor for supported source types.

## Remaining connector work
Telegram Bot API channel/group enumeration and private media playback require the bot to be present with suitable permissions and a separate authenticated connector. Arbitrary website pages require provider-specific adapters and must not be scraped or proxied blindly.
