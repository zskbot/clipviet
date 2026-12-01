# Video Metadata & Rights Importer (Preview)

This tool validates a user-supplied JSON or CSV inventory and writes a review report only. It does not crawl websites, download media, call provider APIs, alter the catalog, publish pages, or enable playback.

## Run

```sh
node scripts/video-rights-importer.mjs --input ./videos.json --output ./rights-review-report.json
node scripts/video-rights-importer.mjs --input ./videos.csv --output ./rights-review-report.json
node --test tests/video-rights-importer.test.mjs
```

Templates (header-only / empty, no sample videos):\n- `docs/examples/video-metadata-import-template.csv`\n- `docs/examples/video-metadata-import-template.json`\n\n## Required columns

`video_id, provider_id, title, creator, source_content_id, source_url, rights_holder, license_reference, evidence_url, documentation_url, expires_at, territories, permitted_uses, source_verified, ownership_verified, performer_age_verified, performer_consent_verified`

For CSV, separate `territories` and `permitted_uses` with semicolons. URLs must use HTTPS. `expires_at` must be a future ISO-8601 timestamp. For the current Vietnam Preview audience, territories must include `VN` or `GLOBAL`; permitted uses must include `metadata_only`. All four verification columns must explicitly be `true`; otherwise the row remains pending. These flags are declarations to be checked against the attached evidence by a human reviewer, not self-authenticating proof.

Media, stream, embed, and download URL columns are deliberately rejected. Do not provide video binaries or stream links to this metadata validator.

## Review states

- `REJECTED`: invalid row shape or duplicate provider/video identity.
- `PENDING_REVIEW`: missing, expired, malformed, or insufficient metadata/rights evidence.
- `READY_FOR_HUMAN_REVIEW`: required fields are present and structurally valid; this is **not legal approval**.

Every report record has `catalogImport=false`, `publicListing=false`, and `playback=false`. A human reviewer must independently verify the underlying evidence, confirm source/ownership and all applicable age/consent requirements, and separately approve the item through the existing provider + per-video rights process. This script never writes approval registries or catalog records.

## Boundaries

- Input must be supplied by the project owner; no URL crawling or discovery.
- Never read or crawl URLs from `danhsach.txt`.
- Do not import Kodi ZIPs, ResolveURL code, adult resolver extensions, downloader logic, or anti-bot bypass code.
- Provider approval is not per-video approval.
- Preview only. No production deployment, database migration, DNS change, or persistent storage mutation.
