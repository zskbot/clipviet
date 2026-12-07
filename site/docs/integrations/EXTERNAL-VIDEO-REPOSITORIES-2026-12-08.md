# External video repository review — 2026-12-08

## Decision

These nine GitHub repositories are software, metadata tooling, or device SDKs. None is a verified, licensed public video catalog for ClipViet. No media files, stream URLs, device credentials, access tokens, or adult-content endpoints were imported or probed.

The existing ClipViet player already supports direct HTTPS MP4 and HLS playback behind the provider/video rights gate. A player SDK does not itself provide videos or distribution rights.

## Repository findings

| Repository | What it contains | ClipViet decision |
|---|---|---|
| bbc/VideoContext | Experimental HTML5/WebGL media composition, effects, and timeline library; Apache-2.0 | Optional editing/composition tool only. Not a catalog or source provider. Evaluate separately before adding a dependency. |
| VideoData/DY-Data | Douyin/TikTok search, profile, video, livestream APIs and scraping/downloader source. README warns against commercial use and mass collection; no LICENSE file was found at the inspected default branch. | Reference-only. No crawler, downloader, bulk scrape, or automatic metadata import. Revisit only with a documented authorized API and platform-compliant permission. |
| over-driver/SevenTV | Android JAV online player; README requests external network access; no LICENSE file found. | Quarantined; not a rights-cleared source and not a web SDK. No media or source endpoints integrated. |
| Solr159/JavBoss | Local video/JAV library manager, metadata scraper, MPV playback, optional magnet/download workflow; GPL-3.0. | Not a hosted video provider. Do not import its scraper, magnet downloader, or adult library into the public site. A future self-hosted local-library connector would need a separate security and GPL review. |
| Ezviz-OpenBiz/EZUIKit-JavaScript-npm | EZVIZ camera live view and cloud/SD-card playback SDK; package metadata shows ISC; README documents accessToken and device playback URLs. | Potential private camera connector only. Requires the user's own EZVIZ account/device and server-side token handling; not a public movie catalog. Package currently advertises beta dependencies and must be compatibility-tested before installation. |
| Ezviz-OpenBiz/EZUIKit-JavaScript | Older EZUIKit web/H5 SDK; README says it is no longer maintained and directs users to the npm package. | Deprecated; do not use for a new integration. |
| Ezviz-OpenBiz/EZUIKit-player-mp4 | MP4 player component package; package metadata says MIT. It does not include media. | Optional player implementation only. Existing ClipViet HTML5 player already supports MP4; compare on a licensed fixture before adding dependency. |
| Ezviz-OpenBiz/EZUIKit-JavaScript-HD | Beta browser plugin for HD/multi-window EZVIZ streams; README says to contact the platform for a formal version. No LICENSE/package metadata was found at the inspected branch. | Blocked pending official distribution permission, license, browser support, and iOS Safari validation. |
| Ezviz-OpenBiz/EZUIKit-OCX | Legacy EZVIZ UI/OCX component. Repository is effectively empty (reported size 0). | Not suitable for modern web/iOS; no integration. |

## Integration boundaries

- Keep all nine records in the source registry as reference/status cards only; registry presence does not enable runtime access.
- Do not add unlicensed media, stream URLs, scrape jobs, or external playback endpoints.
- Keep all provider and per-video approvals fail-closed. A public listing or playback requires provider approval plus per-title rights, ownership, source, age/consent, permitted-use, region, and expiry checks.
- Do not place EZVIZ access tokens in browser code, Git, static JSON, or public Workers variables. A private EZVIZ connector would require a server-side secret and an owner-controlled device.
- Do not install beta/legacy SDKs into the current Pages static build. First confirm the actual deployment target, package compatibility, license, iPhone Safari behavior, and free-tier resource cost.
- DY-Data's own README disclaims commercial use and bulk collection; do not treat its endpoints as permission to republish Douyin/TikTok videos.
- SevenTV and JavBoss are not licensed media catalogs. Keep them quarantined from ClipViet public search and playback.

## Acceptance criteria for a future active connector

1. A written provider/API license and permission to display or distribute the exact content.
2. A provider adapter that returns metadata only until rights approval is verified.
3. Per-title evidence and region/expiry checks before listing or playback.
4. HTTPS host allowlists, redirects disabled or revalidated, timeouts, response-size limits, and safe error handling.
5. No secrets in client code or static artifacts.
6. Tests with licensed sample media on desktop Chromium and iPhone Safari.
7. CI and Cloudflare Preview pass before any production or DNS change.

## Scope of this review

This change documents the repository audit and exposes the reviewed projects in the existing integration registry. It does not add dependencies, activate any provider, publish media, modify Worker secrets, change databases, deploy Production, alter DNS, or merge to main.
