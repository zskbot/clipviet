# ClipViet bulk source intake (Preview)

**Tracking issue:** https://github.com/zskbot/clipviet/issues/171  
**Intake form:** https://clipform.io/65f98b051  
**Initial state:** every submitted candidate starts at `PENDING_REVIEW`.

## Purpose and boundaries

Clipform is the human intake surface. GitHub Issue #171 tracks engineering and manual review. The importer accepts only user-supplied JSON, CSV, or newline-separated URL text. It parses strings locally and does not fetch candidate URLs.

The URL parser:
- normalizes HTTP(S) URLs and removes fragments;
- deduplicates canonical URL strings;
- classifies `/api.php/provide/vod/` as an AppleCMS API candidate and other URLs as website candidates;
- rejects malformed URLs, embedded credentials, signed/secret query parameters, and direct media/stream file URLs;
- records `networkRequests: 0` in its result.

Classification is a syntactic hint, not verification. AppleCMS classification does not establish that an endpoint exists, is official, or grants access.

## Source record and rights state

Each record has a stable source ID, canonical candidate URL, source type, declared auth mode, status, rights status, evidence references, quarantine flag, and separate metadata/catalog/playback gates.

Allowed states:
- `PENDING_REVIEW`: default; missing, unclear, or unverified evidence.
- `METADATA_ONLY`: manually reviewed evidence grants metadata use only. This may enter a human metadata-review queue; it does not write to the catalog or enable playback.
- `APPROVED`: provider-level rights have been manually reviewed. This does not approve any individual video and does not enable playback.
- `REJECTED`: manually rejected or rights evidence has expired.
- `UPSTREAM_UNAVAILABLE`: only a timeout from an explicitly authorized, documented, read-only probe. No automatic probing is implemented.

Missing rights, missing official API documentation for AppleCMS candidates, missing territory, missing expiry, missing rights-holder/license evidence, or absent manual approval keeps the source quarantined. Expired rights are rejected. A self-attested Clipform answer is not independent verification. The JSON/CSV importer also ignores any submitted `providerRightsVerified`, `officialApiDocsVerified`, or `manualReview` values and forces those trust fields to false/null. Only a separate trusted reviewer workflow may create an approval decision; that workflow is not exposed by the intake parser.

## Required evidence

For a provider:
- official API documentation and documented endpoint/schema, if applicable;
- verified rights holder and license reference;
- HTTPS evidence reference for written rights;
- explicit scope (metadata, official embed, owner-hosted stream, redistribution);
- territories, effective date and expiry;
- platform/use restrictions and takedown contact/process;
- provenance, lawful age and informed consent checks where applicable;
- manual reviewer, timestamp, reason and evidence references.

For every video, separately:
- stable source content ID and canonical page URL;
- verified metadata and provenance;
- rights-holder/license evidence covering that exact item and requested use;
- territory and expiry;
- age/consent and moderation checks where applicable;
- a separate manual decision and audit reference.

Provider approval never substitutes for per-video approval. The `evaluateSourceRights` and `evaluateVideoRights` gates are separate. Playback can be enabled only when the normalized provider record and the independently evaluated video record are both approved for the exact use and territory, both licenses are current, age/consent and provenance checks pass, and both manual decisions carry evidence references. The intake validator itself always emits `catalogWriteEnabled: false` and `playbackEnabled: false`.

## Secrets and technical diagnostics

Clipform, GitHub issues, repository files and logs must never contain API keys, tokens, cookies, passwords, Authorization headers, signed URLs, or private stream URLs. The form asks only for auth mode (for example, API key or OAuth), not the credential.

If credentials are later explicitly authorized, configure them only as Cloudflare Worker Preview encrypted secrets through the Cloudflare secret manager. Do not commit values or print them in logs. This implementation does not create or change secrets.

Capture only non-secret technical contract metadata from official documentation: catalog/detail endpoint paths, schema version, pagination, rate limits, exact media-host allowlist, and documented auth mode. Do not guess paths. Exact host allowlist checks are local string checks; no host is contacted.

## Read-only probe policy

No provider probes run as part of parsing or validation. A future probe must have:
1. official documentation for the exact endpoint and schema;
2. explicit authorization and a Preview-only target;
3. read-only method and bounded timeout;
4. exact host allowlist;
5. no redirects to unapproved hosts;
6. secret-redacted diagnostics.

No crawl/scrape, download, proxy, embed, playback, bulk import, geo/auth/paywall/DRM bypass, or upstream resolver execution is implemented.

## Local validation

Use a local JSON, CSV or text file supplied by the authorized operator:

```sh
node scripts/source-intake/validate.mjs ./source-intake.json
node --test tests/source-intake.test.mjs tests/video-rights-importer.test.mjs
```

The CLI prints counts and error codes only. It never echoes input rows or secret values. Do not commit submitted intake files or credentials.

Preview acceptance sequence:

```sh
node --check scripts/source-intake/validate.mjs
node --test tests/source-intake.test.mjs
node scripts/sync-pages-catalog.mjs
```


## Existing test-suite repair

The Preview branch contains a syntax-only correction in the inherited `tests/video-rights-importer.test.mjs` fixture: a literal escaped newline between object properties was replaced with a real source newline. No importer behavior or parent PR branch was changed.

## Preview guardrails

- Target Cloudflare Pages project: `clipviet-live-preview`, connected to `zskbot/clipviet`; the supplied `clipviet-live-independent-preview` URL belongs to the separate `zskbot/clipviet.live` repository and is intentionally not used for this PR.
- Preview branch only; no `main`, Production, DNS, D1/R2 or database migration changes.
- No existing catalog records are changed.
- No candidate is published automatically.
- `catalogWriteEnabled` and `playbackEnabled` remain false in importer output.
- SMRZips stays `REFERENCE_ONLY`; ResolveURL is not executed by ClipViet runtime.
