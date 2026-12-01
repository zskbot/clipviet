# SMRZips integration review

**Status:** REVIEW REQUIRED  
**Target:** ClipViet Preview only  
**Repository:** https://github.com/zskbot/smrzips

## Scope

SMRZips is treated as a reference repository for Kodi add-ons and Python-based resolver components. It is not a video catalogue, a list of licensed assets, or proof that ClipViet may display or distribute any video.

The ResolveURL component belongs to the Kodi/Python ecosystem. It is not a browser JavaScript library and must not be executed directly in HTML5 pages, GitHub Pages, Cloudflare Pages, or Cloudflare Workers.

## Explicit exclusions

The ClipViet website runtime must not include or execute:

- Downloaded ZIP add-ons or Kodi plugin packages from SMRZips.
- Adult-site host extensions or unrelated third-party resolver modules.
- CloudRequest or any code intended to circumvent Cloudflare, bot controls, login, paywalls, geographic restrictions, or other access controls.
- Downloader, stream extraction, proxy, segment relay, or re-hosting behavior sourced from this repository.

No websites listed in `danhsach.txt` are crawled or queried as part of this integration.

## Catalog and playback gate

This integration does not add videos to the catalog. A video may be considered for catalog ingestion only when its individual record has:

1. A stable source content ID and canonical source URL.
2. Verified title and required metadata (including source/provider attribution).
3. Evidence identifying the rights holder and the applicable license or written permission.
4. Explicit permission for the intended display/embed, distribution, territory, and duration.
5. Verified performer age and informed consent where applicable, plus provenance and moderation review.
6. A valid rights expiry date, takedown contact, and audit trail.

A public URL, working resolver, reachable host, Kodi add-on, or upstream API response does not establish distribution rights. Provider-level approval never substitutes for per-video approval. Until the complete record is approved, the item remains excluded from public listing and playback.

## Licensing and provenance

Do not copy or bundle SMRZips ZIP archives, Python source, host plugins, or third-party modules into ClipViet. Before any future source reuse or redistribution, review the exact upstream file's license, notices, dependencies, and the licenses of the relevant third-party projects. Preserve required notices and source-offer obligations where applicable. This Preview integration records a repository reference only; it does not vendor upstream code.

## Preview implementation

- Registry entry: `smrzips-kodi-resolveurl`.
- State: `REVIEW REQUIRED`.
- Runtime execution: disabled.
- Catalog import: disabled.
- Playback: disabled.
- External source crawling: disabled.
- Production deployment and `main` changes: out of scope.

## Acceptance checks

- The Integration Registry displays SMRZips with the REVIEW REQUIRED state.
- The documentation link opens this page.
- The website bundle does not import or execute Kodi/Python ZIP contents.
- Existing catalog data and rights gates remain unchanged.
- Preview CI and the deployed Preview page are checked before considering the work complete.
