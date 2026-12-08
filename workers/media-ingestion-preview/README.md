# ClipViet Media Ingestion — Preview foundation

This is the permission-gated ingestion foundation. It is intentionally **not activated** and does not fetch, download, store, or publish media until a provider-specific official adapter and the dedicated Preview resources are reviewed.

## Rights model

The new migration adds three independent booleans to each per-video rights record:

- `can_stream`: permission to stream/play from the source.
- `can_download`: permission to download the original media bytes.
- `can_store`: permission to retain a copy in ClipViet storage.

All default to `0`; existing rights records remain denied. R2 ingestion requires BOTH `can_download=1` and `can_store=1`, as well as enabled provider, approved connector, approved per-video rights, unexpired licenses, provenance, ownership, performer-age and consent verification. Stream-only permission never authorizes a stored copy.

## Current implementation boundary

- `src/policy.mjs`: fail-closed eligibility, exact-host URL validation, redirect/MIME/size checks.
- `src/adapters/index.mjs`: empty adapter registry. No generic URL fetcher exists.
- `test/policy.test.mjs`: Node built-in policy tests.
- Migration: adds rights dimensions, job queue and asset index. It must be applied only to the dedicated Preview Provider Registry D1 database after its identity is confirmed.

No client-supplied media URL is accepted. A future adapter must obtain media URLs from the provider's official API/SDK, use provider credentials held in Worker secrets, reject redirects and private/reserved network destinations, enforce byte/time limits, stream to a private R2 bucket, calculate SHA-256, and write the asset index only after successful storage.

## Preview-only activation checklist

1. Confirm the account remains on a no-payment Free plan.
2. Review the R2 free allowance and ensure there is a hard operational stop below 10 GB-month, 1 million Class A and 10 million Class B operations. Cloudflare does not provide a per-bucket hard billing cap; usage beyond the free allowance can be billed.
3. Create a dedicated private Preview bucket only after the cost gate is accepted.
4. Confirm the exact dedicated Preview D1 database and apply migration 0006 there only.
5. Add one provider-specific adapter only after written download + storage rights are verified.
6. Configure a bounded ingestion worker with no public bucket access, no custom domain and no Production bindings.
7. Test unauthorized, expired, stream-only, no-download, no-store, redirect, wrong-host, private-IP, MIME, size, checksum and cancellation cases.
8. Verify Preview HTTP and storage behavior before any public playback integration.

## Not done

- No R2 bucket was created or bound.
- No D1 migration was applied.
- No Worker was deployed.
- No source adapter is enabled.
- No media bytes were downloaded or stored.
- No Production, DNS, custom-domain or public-access changes were made.
