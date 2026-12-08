# ClipViet shared library setup (Preview)

The direct player can read the shared catalogue publicly. Writes require two server-side secrets and an admin token entered into the player UI. The GitHub token is never sent to the browser.

## 1. Create a GitHub fine-grained token

Create a fine-grained personal access token scoped to **only** `WebSandBox/clipviet-library`.

Required repository permissions:
- Contents: Read and write
- Metadata: Read-only

Do not grant access to other repositories. Do not paste the token into ClipViet or a chat.

## 2. Add Preview-only Cloudflare variables

Cloudflare Dashboard → Workers & Pages → `clipviet-live-preview` → Settings → Variables and Secrets → Preview.

Add these values:

| Name | Type | Value |
|---|---|---|
| `CLIPVIET_LIBRARY_GITHUB_TOKEN` | Secret | Fine-grained token from step 1 |
| `CLIPVIET_LIBRARY_ADMIN_TOKEN` | Secret | A separate random secret, at least 32 characters |
| `CLIPVIET_LIBRARY_BRANCH` | Plaintext | `main` |

Save and trigger a new Preview deployment. Do not add these secrets to Production.

The existing `UNIVERSAL_SOURCES` KV binding is used for hashed-IP write rate limits when available. If the binding is not configured, admin-token authentication still applies, but the KV-backed rate limit is unavailable.

## 3. Use the Preview player

Open `/watch/direct.html` on the Preview hostname. Enter the value of `CLIPVIET_LIBRARY_ADMIN_TOKEN` in **KẾT NỐI THƯ VIỆN CHUNG**. The page keeps it in the current browser session only.

- Single URL: saves its metadata to the shared repository when loaded into the player.
- Batch: accepts up to 100 URLs and writes one batch record plus new video records and the catalogue update.
- Playback: records `play_requested`, `playing`, `paused`, `ended`, and `error`. The `playing` event is emitted only after the browser confirms playback.
- Read: the shared catalogue and latest 50 playback events are readable across devices without a GitHub login.

## Storage and safety

Only metadata and URL references are stored; media bytes are not uploaded. URLs must be HTTPS, without embedded credentials, IP-literal/private/local hosts, or token/signature-style query parameters. Sources still control playback through CORS, authorization, DRM and hotlink rules.

GitHub is a metadata/event archive, not a high-throughput event database. Writes use a non-force Git ref update; if concurrent updates race, the API rejects the write instead of overwriting a newer catalogue. Retry after a conflict. Keep repository backups for recovery.

## Verification checklist

- [ ] Preview deployment succeeds for the latest PR commit.
- [ ] Both secrets are present in the Preview environment.
- [ ] `GET /api/library` returns `ok: true`.
- [ ] One authorized URL import appears in `library/index.json`.
- [ ] A real `playing` event appears under `library/history/YYYY/MM/`.
- [ ] The same catalogue/history is visible from another device.
- [ ] A batch of 100 URLs saves and deduplicates correctly.
