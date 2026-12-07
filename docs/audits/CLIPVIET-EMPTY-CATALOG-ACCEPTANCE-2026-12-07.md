# ClipViet empty-catalog and licensed HLS acceptance — 2026-12-07

## Scope and safety boundary

- Target: `staging/authorized-video-platform-20261207` only.
- Preview only. Do not deploy Production, edit DNS, or merge to `main`.
- Provider candidates without a current provider-level license and per-video approval remain quarantined.
- No upstream provider endpoint is probed by this acceptance test.
- The HLS fixture is a synthetic, locally stored test asset. It is not a public catalog item and does not authorize playback of any real provider content.

## Expected empty-catalog behavior

### Homepage

- While requests are pending, the page may show a loading state.
- With a successful empty metadata response, featured content changes to `Chưa có video nổi bật`.
- The featured Play and Watch actions are hidden/disabled.
- The category grid remains hidden and the page shows the approved-metadata empty message.
- The catalog reports `0 VIDEO KHẢ DỤNG` and displays the no-video explanation.
- Search with no matching results displays `Không tìm thấy video phù hợp.`.
- A metadata/API failure is shown as an error state, not mislabeled as a successful empty catalog.

### Metadata API contract

With no approved metadata provider configured, the endpoints must return HTTP 200 and JSON:

- `GET /api/catalog/categories`: `success: true`, `data: []`, `categories: []`, `count: 0`, `playbackEnabled: false`, `empty: true`, `code: NO_APPROVED_METADATA_SOURCE`.
- `GET /api/catalog/videos?page=1`: `success: true`, `items: []`, `total: 0`, `page: 1`, `pageCount: 0`, `playbackEnabled: false`, `empty: true`, `code: NO_APPROVED_METADATA_SOURCE`.
- Neither request may contact an upstream provider when the approved-provider list is empty.

Metadata is not playback authorization. Metadata responses must not expose playable media URLs.

### Playback API and player

- Missing `sourceId` or `vodId` renders `Chưa có nội dung`.
- The video element starts with no `src`, `preload="none"`, and no autoplay.
- The player must not load HLS.js or request a manifest until a selected video has passed provider-level and per-video rights checks and a valid HTTPS media URL has been returned by the dedicated Playback API.
- Missing, unknown, expired, pending, or unapproved content must fail closed; no direct source URL fallback is allowed.
- The Play action remains disabled until the authorized media URL is validated.
- Diagnostics are unavailable unless the selected video is rights-approved.

## Local HLS fixture

- Fixture directory: `tests/fixtures/hls/`.
- Manifest: `authorized-sample.m3u8`.
- Segment: `segment-000.ts`.
- Test command: `node --test tests/empty-catalog-preview.test.mjs`.
- The test verifies a local VOD manifest, local segment presence, and absence of external media URLs.

## CI acceptance commands

```sh
node --input-type=module --check < site/app.js
node --input-type=module --check < site/watch/source-player.js
node --input-type=module --check < workers/catalog-metadata-preview/index.js
node --test \
  tests/empty-catalog-preview.test.mjs \
  tests/video-api-contract.test.mjs \
  tests/video-search-contract.test.mjs \
  tests/provider-rights-gate.test.mjs
```

## iPhone Safari manual acceptance

The repository fixture is synthetic and local. To complete a real Safari decode test, serve the fixture from the Preview origin (or an isolated test harness) with correct HLS MIME/CORS headers and verify:

1. The empty player route does not request a manifest or segment.
2. A separate test-only fixture session can load the manifest and segment on iPhone Safari.
3. Playback begins only after an explicit user gesture.
4. No real provider URL, catalog item, or unapproved source is used.

This manual device check is not claimed as passed by CI. Record device/iOS version, Preview commit, manifest response, segment response, and observed playback result before marking it complete.

## Current implementation review

The staging source already contains the empty featured/catalog states, metadata API empty responses, a player no-content branch, rights checks, and a synthetic HLS fixture. This document records the acceptance contract; CI and live Preview checks must still pass on the resulting commit.
