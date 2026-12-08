# ClipViet Media Ingestion — Preview

This Worker is a fail-closed, permission-gated ingestion pipeline. It is intentionally disabled by default.

## Permission model

Each provider/video pair has independent rights flags:
- `can_stream`: playback permission.
- `can_download`: permission to retrieve a copy.
- `can_store`: permission to retain that copy.
- performer age, performer consent and distribution-rights verification are separate mandatory asset-level flags. Viewer age assurance is a separate playback-time control and must be enforced by the existing Playback/authentication service before any public media URL is issued.
- evidence reference, allowed media host list and expiry are mandatory.

The three permissions are independent. Playback requires `can_stream`; R2 ingestion requires BOTH `can_download` and `can_store`, plus age, consent, distribution-rights verification and an unexpired license. A stream-only record remains playable only through the existing rights-gated Playback service and never enters the download queue. Download/storage permission does not automatically grant public playback. Unknown or expired rights stay quarantined.

## API

- `GET /health` — readiness only; no secrets or URLs returned.
- `POST /v1/admin/rights` — write a per-item rights decision (Bearer `MEDIA_INGESTION_ADMIN_TOKEN`).
- `POST /v1/admin/jobs` — enqueue an approved item.\n- `POST /v1/admin/revoke` — revoke item rights, purge stored R2 objects and fail pending jobs.
- `GET /v1/admin/jobs` — inspect recent jobs.
- `POST /v1/admin/process` — process one queued job manually (Preview only).

The Worker accepts only provider IDs from the fixed AppleCMS adapter registry and video IDs. It never accepts a client-supplied media URL. It resolves metadata through the fixed Catalog Worker URL, then validates the resolved URL against the independently approved host list, uses HTTPS with redirects disabled, and stores only MP4/WebM objects.

## Current media-format boundary

The five current AppleCMS adapter sources primarily expose HLS playlists. This first ingestion worker deliberately keeps HLS as authorized source playback only; it does not download HLS playlists or segments. HLS packaging/multi-object rewrite is a separate media pipeline and is not falsely reported as implemented. MP4/WebM only are accepted by this worker.

## Storage and cost guardrails

- Private R2 binding only; no public bucket, r2.dev URL, custom domain or DNS.
- Application quota: 4 GiB total, 150 MiB per object, 1,000 objects.
- Ingestion disabled by default; set `MEDIA_INGESTION_ENABLED=true` only after confirming account-wide R2 usage and billing controls.
- Cloudflare's free R2 allowance is shared at account level: 10 GB-month storage, 1 million Class A and 10 million Class B operations. Usage above those allowances is billed. The application quota cannot guarantee $0 if other account buckets consume the shared allowance; do not enable ingestion without an account-level cost review.
- The Preview R2 bucket exists and the Worker is deployed. The D1 schema is applied to the existing Preview rights database. The Worker does not create or expose secrets automatically.

## Deploying Preview

1. Create a dedicated D1 database and private R2 bucket only after confirming the account-level free allowance and billing exposure.
2. Apply `schema.sql` to that Preview D1 database only.
3. Copy `wrangler.example.toml` to `wrangler.toml`, fill the Preview IDs, and keep `MEDIA_INGESTION_ENABLED=false`.
4. Set `MEDIA_INGESTION_ADMIN_TOKEN` as a Worker Preview secret (32+ random characters; never commit it).
5. Deploy the Worker to its generated `workers.dev` Preview endpoint.
6. Run rights fixtures and API smoke tests. Only then consider enabling the queue, after explicit cost review.

No Production deployment, DNS, custom domain, public bucket, arbitrary URL proxy, DRM bypass or PR merge is included.
