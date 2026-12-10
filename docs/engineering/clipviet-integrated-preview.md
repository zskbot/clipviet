# ClipViet integrated adapter Preview

## Scope and safety state

- This branch is based directly on `main`; it does not merge or retarget PR #173 or #174.
- The five candidate AppleCMS providers remain `PENDING_RIGHTS`.
- Provider URLs may be present as configuration metadata, but no upstream request is permitted until provider-level rights approval is valid.
- Per-video metadata and playback require separate, current, verifiable evidence. Playback additionally requires an explicit permitted use and approved media host.
- Use only synthetic local HLS media for player QA. Never use a real provider stream as a fixture.
- Preview only. No production deployment, DNS change, main-branch write, or PR merge is authorized.

## Shared adapter core

`lib/applecms-core.mjs` is the shared pure module used by:
- `lib/maccms-provider.mjs` (Next.js API path)
- `workers/catalog-api/applecms.js`
- `workers/catalog-metadata-preview/index.js`

It owns playlist grouping and leaf-category normalization. Runtime-specific code remains responsible for transport, cache, rights decisions and response shape.

### Playlist delimiter clarification

The serialized grammar is `episode-label$url`. The first `$` is therefore the label/URL boundary. A URL may itself contain later dollar signs (for example, a signed query/path); splitting at the last dollar would truncate that URL. The parser deliberately uses the first delimiter and has regression coverage for signed URLs, multiple routes and empty labels.

### Categories

A visible category must have a non-zero `type_pid` and must not itself be a parent of another category. Parent categories are not selectable leaf categories.

## Player fixture

Open `/diagnostics/hls-fixture.html` on the Preview site.

- A short synthetic black-frame MPEG-TS segment is embedded as base64 and materialized as a browser Blob.
- The first route intentionally fails; use the route-switch button to load the local valid fixture.
- The watchdog checks for a decoded frame within 12 seconds.
- Route changes and page exit destroy the active HLS instance, clear the watchdog and release Blob URLs.

The page must be tested in Chromium and Safari/iOS. A successful static build is not evidence of successful media decoding on a real iPhone.

## Acceptance

1. `node --test tests/applecms-core.test.mjs tests/applecms-runtime-adapter.test.mjs tests/maccms-provider.test.mjs`
2. Worker and browser JavaScript syntax checks.
3. Cloudflare Pages Preview build for this branch succeeds and its URL returns HTTP 200.
4. Confirm `/api/providers/applecms/status` reports all five providers as `PENDING_RIGHTS`; no upstream source requests are made.
5. Verify the synthetic fixture on a real browser, including Safari/iOS.
6. Do not enable any real provider without rights evidence and human review.
