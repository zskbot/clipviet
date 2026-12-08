# ClipViet shared library setup (Preview)

## Storage decision

The shared runtime library uses the existing Cloudflare Pages KV binding `UNIVERSAL_SOURCES`. This avoids GitHub API credentials entirely: visitors do not enter a key or token, and the Pages Function does not need a GitHub token.

The private `WebSandBox/clipviet-library` repository remains the versioned schema/documentation archive. It is **not** the live write database in this tokenless configuration. GitHub's private-repository API cannot accept anonymous writes; syncing every URL and playback event into that private repository would require a server-side GitHub credential. The live shared records are instead persisted in Cloudflare KV.

## Required Preview binding

The Pages project must have the existing KV namespace binding:
- Binding name: `UNIVERSAL_SOURCES`
- Scope: Preview deployment for `clipviet-live-preview`

This binding is already used by `/api/sources`; reuse the same namespace. Library keys are isolated under `clipviet:library:` and do not overwrite source catalogue keys.

No `CLIPVIET_LIBRARY_GITHUB_TOKEN`, admin token, user login, or browser API key is required.

## Runtime behavior

Open `/watch/direct.html` on the Preview hostname.

- Single URL: saves a normalized video record to KV.
- Batch: accepts up to 100 URLs, deduplicates them, writes video records and a batch record.
- Playback: writes `play_requested`, actual `playing`, `paused`, `ended`, and `error` events to KV.
- Shared read: catalogue and recent history are visible across devices using the same Preview hostname.
- History events are retained without automatic expiration; monitor Cloudflare KV account quotas and usage.

## Safety

- Same-origin POST only.
- Rate limits use a SHA-256 digest of the connecting IP; raw IPs are not stored.
- Import limit: 20 batches per IP per 10 minutes; playback events: 180 per IP per 10 minutes.
- Up to 100 URLs per import and 1 MB request payload.
- HTTPS only; rejects embedded credentials, IP-literal/local/private hosts, and token/signature-style query parameters.
- Metadata and URL references only; media bytes are not uploaded.
- The source server still controls playback through CORS, authorization, DRM, and hotlink rules.

KV is eventually consistent and does not provide transactional compare-and-swap. Concurrent requests can race on duplicate detection, so identical URLs may very briefly be duplicated in separate batch responses, although deterministic video keys converge to one record. KV is suitable for this low-volume Preview library, not a high-throughput event ledger. D1 would be the better next step if transactional deduplication or large-scale event analytics are required.

## Verification checklist

- [ ] Preview deployment succeeds for the latest PR commit.
- [ ] `GET /api/library` returns `ok: true`.
- [ ] One URL import appears in KV and is visible on another device.
- [ ] A real `playing` event appears in shared playback history.
- [ ] A batch of 100 URLs saves and deduplicates correctly.
- [ ] No browser or server GitHub credential is needed.
