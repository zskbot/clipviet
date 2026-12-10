# ClipViet provider integration — Preview scope

## Five AppleCMS V10 sources supplied by the project

| ID | Base endpoint | Role |
| --- | --- | --- |
| souavzy | https://api.souavzy.vip/api.php/provide/vod/ | Primary |
| apiyutu | https://apiyutu.com/api.php/provide/vod/ | Backup 1 |
| lbapi9 | https://lbapi9.com/api.php/provide/vod/ | Backup 2 |
| slapibf | https://slapibf.com/api.php/provide/vod/ | Backup 3 |
| jipinvip1 | https://jipinvip1.com/api.php/provide/vod/ | Backup 4 |

All five use the AppleCMS V10 collection protocol. The original measured integration specification is `api/video/视频源接入规范.txt`; it is the source of truth for request grammar and response handling.

## Endpoint contract

| Operation | Request | Response data used |
| --- | --- | --- |
| Categories | `?ac=list` | `class[]` only |
| Catalog page | `?ac=detail&pg=<page>` | `list[]`, `page`, `pagecount`, `limit`, `total` |
| Category filter | `?ac=detail&t=<type_id>&pg=<page>` | `list[]` |
| Search | `?ac=detail&wd=<UTF-8 encoded keyword>&pg=<page>` | `list[]` |
| Single item detail | `?ac=detail&ids=<vod_id>` | `list[0]` |

**Important:** `ac=list` is for categories. It is not the content catalogue. The content list must use `ac=detail`; the `ac=list` `list[]` rows are incomplete and must not be used for poster cards.

## Pagination and normalization

- Read `limit`, `page`, `pagecount`, and `total` from each response. Do not assume a fixed page size; ApiYutu was measured at 10, while Souavzy, LBApi9 and Slapibf were measured at 20. JipinVIP1 must be response-driven.
- Category navigation uses leaf categories with `type_pid != 0`; parent categories remain grouping labels and should not be rendered as empty category filters.
- Normalize numeric-looking strings at the adapter boundary. Empty strings are valid source values.
- Namespace IDs by source: `${sourceId}:${vod_id}`; IDs can collide across providers.
- Search uses UTF-8 URL encoding. Search totals may differ by provider and are not expected to match.
- Detail lookup uses `ac=detail&ids=<vod_id>`; cap comma-separated batches at 10.

## Play-line parser contract

The source specification requires this exact order: split routes on `$$$`, split episodes on `#`, then use `segment.lastIndexOf("$")` to separate the episode label from the URL. Empty labels receive a sequence fallback. Route labels are aligned by index with `vod_play_from`. Keep regression coverage for multiple routes, multiple episodes, empty labels, malformed URLs, and provider-ID collisions.

## Live diagnostics versus rights

Technical API diagnostics and permission to display or play content are different decisions:

- The diagnostics runner calls only the five fixed HTTPS AppleCMS endpoints and checks HTTP status, JSON validity, categories, first catalog page, category filtering, keyword search, and one item detail.
- The report records operational results and response schema/counts; it does not expose playback URLs or download media.
- Provider rights approval remains a separate gate for public catalogue publication and playback. A successful HTTP/API probe does not grant redistribution, embedding, streaming, or other content rights.
- Playback remains disabled unless provider-level and per-video approval independently authorize the requested use.

## Run the live probe

From a trusted Node.js 20+ environment with outbound HTTPS access:

```sh
node scripts/probe-applecms-sources.mjs
```

The probe runs sequentially with a 15-second timeout, one retry for transient failures, and a short per-source delay. It prints a JSON report with per-operation status and response field names. It never follows redirects, fetches media URLs, or writes provider content into the repository.

## Preview boundary

No Production deploy, DNS/domain update, PR merge, secrets, database schema, or migration changes are included. The five endpoints are fixed in the probe allowlist; arbitrary host input is not accepted.
