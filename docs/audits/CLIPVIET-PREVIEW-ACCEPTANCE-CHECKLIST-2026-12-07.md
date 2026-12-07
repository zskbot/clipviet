# ClipViet Preview acceptance checklist — 2026-12-07

Target branch: `staging/authorized-video-platform-20261207`

## Build and deployment
- [ ] Cloudflare Pages Preview build uses the exact staging commit.
- [ ] `node scripts/sync-pages-catalog.mjs` exits successfully.
- [ ] Output directory `site/` is deployed.
- [ ] Deployment environment is `preview`, not `production`.
- [ ] `main` and Production deployment settings remain unchanged.

## Static site and mobile
- [ ] Homepage and browse page load over HTTPS.
- [ ] Search and category filters work.
- [ ] Pagination and empty/error states are usable.
- [ ] Detail page and player route load without JavaScript console errors.
- [ ] iPhone Safari: viewport, safe areas, orientation, touch targets, scrolling, and keyboard behavior.
- [ ] HLS: native Safari playback path, loading/error state, and cleanup on source change.

## API and rights
- [ ] Metadata API returns only rights-approved metadata.
- [ ] Pending/unconfigured providers are not contacted.
- [ ] Metadata-only approval never returns a playback URL.
- [ ] Playback endpoint rejects pending, expired, region-mismatched, or use-mismatched rights.
- [ ] Only exact approved media hosts are accepted.
- [ ] CORS allows only the ClipViet Pages Preview origin(s).
- [ ] Test with a controlled fixture or asset for which distribution and playback rights are documented.

## Operational checks
- [ ] Record Pages deployment ID, commit SHA, build stage results, and Preview URL.
- [ ] Record metadata Worker and playback Worker health separately.
- [ ] No DNS, custom-domain, Production, main-branch, database, or secret changes.
- [ ] Do not activate any candidate provider until provider-level and per-video evidence has been independently reviewed.
