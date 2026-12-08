# ClipViet shared library setup (Preview)

The direct player has no user-facing API key, GitHub token, or admin-token field. Visitors use the player normally. The Pages Function writes to the private GitHub repository using a server-side credential that is never sent to browsers.

## Server-side configuration

A private GitHub repository cannot accept anonymous writes. The Preview backend therefore needs one fine-grained GitHub credential stored as a Cloudflare secret. This is a one-time owner-side setup, not something visitors enter.

Create a fine-grained personal access token scoped to **only** `WebSandBox/clipviet-library`:
- Contents: Read and write
- Metadata: Read-only

Cloudflare Dashboard → Workers & Pages → `clipviet-live-preview` → Settings → Variables and Secrets → Preview:

| Name | Type | Value |
|---|---|---|
| `CLIPVIET_LIBRARY_GITHUB_TOKEN` | Secret | Fine-grained token described above |
| `CLIPVIET_LIBRARY_BRANCH` | Plaintext | `main` |

The `UNIVERSAL_SOURCES` KV binding must also be available in Preview. It provides hashed-IP write rate limits; if it is absent, write requests fail closed with HTTP 503 rather than opening an unthrottled public write endpoint.

Do not add these settings to Production. Never place the GitHub credential in HTML, JavaScript, localStorage, or chat.

## Use

Open `/watch/direct.html` on the Preview hostname. No login or token entry is required for visitors.

- Single URL: saves metadata to the shared repository when loaded into the player.
- Batch: accepts up to 100 URLs and writes a batch record, new video records, and the catalogue update.
- Playback: records `play_requested`, actual `playing`, `paused`, `ended`, and `error`.
- Read: the shared catalogue and latest 50 playback events are readable across devices without a GitHub login.

## Storage and safety

Only metadata and URL references are stored; media bytes are not uploaded. URLs must be HTTPS, without embedded credentials, IP-literal/private/local hosts, or token/signature-style query parameters. Sources still control playback through CORS, authorization, DRM and hotlink rules.

GitHub is a metadata/event archive, not a high-throughput event database. Writes use a non-force Git ref update; if concurrent updates race, the API rejects the write instead of overwriting a newer catalogue. Retry after a conflict. Keep repository backups for recovery.

## Verification checklist

- [ ] Preview deployment succeeds for the latest PR commit.
- [ ] The GitHub secret and branch variable are present in Preview.
- [ ] `UNIVERSAL_SOURCES` KV binding is available in Preview.
- [ ] `GET /api/library` returns `ok: true`.
- [ ] One URL import appears in `library/index.json`.
- [ ] A real `playing` event appears under `library/history/YYYY/MM/`.
- [ ] The same catalogue/history is visible from another device.
- [ ] A batch of 100 URLs saves and deduplicates correctly.
