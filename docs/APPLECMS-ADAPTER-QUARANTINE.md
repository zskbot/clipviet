# AppleCMS adapter — implementation and quarantine policy

## Implemented in this branch

- `src/providers/applecms/adapter.mjs`: reusable AppleCMS V10 adapter.
- `tests/applecms-adapter.test.mjs`: parser, mapping, paging, search, detail, error and rights-gate tests.
- `site/diagnostics/hls-fixture.html`: browser-only HLS sample harness for authorized device QA.
- `scripts/sync-pages-catalog.mjs`: Cloudflare Pages Preview build runs the fixture-only adapter test and existing provider-rights contract tests.

## Provider contract

The adapter exposes:

- `getCategories()`: calls `ac=list` and returns leaf categories only.
- `list({ page, categoryId, keyword })`: calls `ac=detail`, maps metadata and preserves upstream `page`, `pagecount`, `total`, and `limit`.
- `search(keyword, options)`: delegates to the same list contract with UTF-8 URL encoding handled by `URLSearchParams`.
- `getById(id)`: calls `ac=detail&ids=...` and returns normalized metadata only.
- `getPlayback(id, videoRights)`: separately checks provider and per-video rights before requesting detail and parsing playlist data. It also requires an explicit per-video media-host allowlist and accepts HTTPS URLs only.

Requests use a 15-second timeout, JSON Accept header, an adapter User-Agent, and one 500 ms retry for upstream errors. The pure `parsePlayUrls(raw, playFrom)` parser supports the AppleCMS `$$$` line separator and `#` episode separator. It uses `lastIndexOf("$", urlStart)` to find the last delimiter before the URL scheme, preserving dollar signs inside a URL. Parsing a fixture is not authorization to publish or play the resulting URL.

## Quarantine defaults

The five source IDs from the supplied integration specification are represented only as quarantined registry metadata:

- `souavzy`
- `apiyutu`
- `lbapi9`
- `slapibf`
- `jipinvip1`

Each defaults to `PENDING_RIGHTS`, `quarantined=true`, `metadataApproved=false`, and `playbackApproved=false`. The registry stores environment-variable names, not upstream URLs. `providerStatus()` does not probe any endpoint. The adapter rejects categories, list, search, and detail calls before invoking fetch while a provider remains quarantined.

No production source URL is configured by this implementation. Do not add a source URL or change a provider to `METADATA_ONLY` / `PLAYBACK_APPROVED` until the relevant rights evidence is reviewed and approved. Playback additionally requires a separate unexpired per-video grant covering the user's territory, explicitly permitting `owner_hosted_stream`, and an exact media-host allowlist. The provider must separately be marked `PLAYBACK_APPROVED`.

## HLS device QA

Open `/diagnostics/hls-fixture.html` from the Preview URL:

1. On iPhone, open the page in Safari and tap **TẢI HLS FIXTURE**. Safari should use native HLS.
2. On Chromium, the page should use hls.js when Media Source Extensions are supported.
3. Confirm manifest metadata, non-zero video dimensions, the playing event, and advancing `currentTime`.
4. Check Safari Web Inspector / browser Console and Network for manifest, CORS, and segment errors.

This fixture is independent from all AppleCMS sources. A successful desktop build or Chromium run does not certify Safari iPhone; the real iPhone check must be recorded separately.

## Test coverage

Run `node --test tests/applecms-adapter.test.mjs` with Node 22 or later. Tests cover leaf categories, metadata normalization, provider-scoped IDs, dollar-delimiter parsing, multiple lines and episodes, query parameters and pagination, upstream HTTP errors/retry behavior, zero-network quarantine behavior, and playback denial without per-video rights. The Pages build also runs the existing repository rights/provider contract tests.

## Deployment boundary

This branch is a Cloudflare Pages Preview candidate only. Do not merge into `main`, trigger Production, change DNS/custom domains, or configure any quarantined source credentials as part of this work.
