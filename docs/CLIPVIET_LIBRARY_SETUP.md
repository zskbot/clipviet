# ClipViet shared library setup (Preview)

## Storage decision

The shared runtime library uses the existing Cloudflare D1 binding `UNIVERSAL_SOURCES_DB` for normalized video metadata, import batches, and playback history. The existing KV binding `UNIVERSAL_SOURCES` is used only for hashed-IP rate limiting.

No GitHub API credential, API key, admin token, user login, or browser token is required. Visitors use the player normally and all devices on the same Preview deployment share the D1 records.

The private `WebSandBox/clipviet-library` repository remains the versioned schema/documentation archive. It is not the live write database in this tokenless configuration: GitHub's private-repository API cannot accept anonymous writes, and mirroring every runtime event there would require a server-side GitHub credential. Runtime video and playback records are stored in D1.

## Existing Preview bindings

The Cloudflare Pages project already has these Preview bindings:
- `UNIVERSAL_SOURCES_DB` → D1 database `9d26b841-680c-4fa2-bb3e-0f1fa537ad22`
- `UNIVERSAL_SOURCES` → KV namespace `4f2338a0e3ed49a6bc674aeae6ef1ca5`

The migration is `migrations/0001_clipviet_library.sql`. It creates only namespaced `clipviet_library_*` tables and indexes; it does not modify existing source tables.

## Runtime behavior

- Single URL: saves a normalized video row to D1.
- Batch: accepts up to 100 URLs, deduplicates by canonical HTTPS URL, and writes video rows in 10-row chunks plus one batch record in a D1 transaction, staying below the SQLite bind-variable ceiling.
- Playback: stores `play_requested`, actual `playing`, `paused`, `ended`, and `error` events.
- Shared read: catalogue and latest 50 history events are visible across devices using the same Preview hostname.
- History is retained without automatic expiry.

## Safety and limits

- Same-origin POST only.
- Rate limits use a SHA-256 digest of the connecting IP in KV; raw IPs are not stored.
- Import limit: 20 batches per IP per 10 minutes; playback events: 180 per IP per 10 minutes.
- Maximum 100 URLs per import and 1 MB request payload.
- HTTPS only; rejects embedded credentials, IP-literal/local/private hosts, and token/signature-style query parameters.
- Metadata and URL references only; media bytes are not uploaded.
- The source server still controls playback through CORS, authorization, DRM, and hotlink rules.

D1 provides SQL uniqueness on canonical URL and transactional batch inserts. It is the source of truth; KV is only the abuse-control counter. Monitor Cloudflare usage and quotas before scaling to high-volume public traffic.

## Verification checklist

- [ ] Preview deployment succeeds for the latest PR commit.
- [ ] `GET /api/library` returns `ok: true` and `storage: cloudflare-d1`.
- [ ] One URL import is visible on another device.
- [ ] A real `playing` event appears in shared playback history.
- [ ] A batch of 100 URLs saves and deduplicates correctly.
- [ ] No browser or server GitHub credential is needed.
