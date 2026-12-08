# ClipViet Unified Video API — Preview

A single read-only API facade over the existing catalog and rights-gated playback Workers.

## Routes

- `GET /health` — service status and route contract.
- `GET /v1/providers` — provider registry from Catalog API.
- `GET /v1/categories?sourceId={id}` — categories.
- `GET /v1/videos?sourceId={id}&page=1&categoryId={id}&keyword={q}` — normalized catalog list.
- `GET /v1/videos/{sourceId}/{videoId}` — video metadata.
- `GET /v1/videos/{sourceId}/{videoId}/playback` — rights-gated playback descriptor.

## Architecture

`Client → api.clipviet.live → Catalog API / Playback API → approved source connectors`

The gateway forwards JSON requests only. It does not accept arbitrary upstream URLs, crawl unknown websites, download media, proxy video bytes, or bypass the playback service's provider-level and per-video rights checks. The playback service remains the authority for whether a video can play.

## Preview configuration

Copy `wrangler.example.toml` to a local `wrangler.toml` in the Worker project and replace the two Preview Worker URLs with their actual `workers.dev` endpoints. Configure only Preview origins. No secrets are required by this gateway.

## Custom hostname

The Worker is initially exposed on its generated `workers.dev` hostname. The desired hostname `api.clipviet.live` requires a Cloudflare Worker custom-domain/DNS attachment in the account. This repository change does not attach a custom domain or change DNS. Do that only after Preview validation and explicit approval.

## Video files and storage

The API consolidates access to catalogs; it does not copy third-party video files into Git or object storage. Only media that ClipViet is authorized to host may be ingested into a dedicated R2 bucket later. Until then, approved source playback remains direct from its provider/CDN and unapproved records remain non-playable.
