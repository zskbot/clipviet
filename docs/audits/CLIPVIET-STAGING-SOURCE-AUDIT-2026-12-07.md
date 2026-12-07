# ClipViet staging source audit — 2026-12-07

## Scope
- Repository: `zskbot/clipviet`
- Audited base: `main` at `ecf816a61c2afd95321f33d854bc916b005677f3`
- Staging branch: `staging/authorized-video-platform-20261207`
- Audit type: source/configuration review. No provider candidate URLs were probed, no media was fetched, and no source was activated.

## Executive result
The repository already contains a rights-aware video catalogue and separate metadata/playback Workers. It is not a clean single-framework application: it contains a Next.js App Router app, a static `site/` application, and separate Worker services. The existing Cloudflare Pages Preview project currently publishes only `site/`.

## Architecture findings
1. `site/` is the current Cloudflare Pages output. The existing project build command is `node scripts/sync-pages-catalog.mjs` and its output directory is `site`.
2. `app/` and `components/` contain a separate Next.js App Router application. The existing Cloudflare Pages Preview build does not run `npm ci` or `next build`; do not assume that Next.js routes are part of the current Preview.
3. The static frontend calls a separate metadata Worker and a separate playback Worker. Provider registry and diagnostics Workers are also present.
4. Keep one canonical frontend/runtime architecture for the next implementation pass. Do not combine the Next.js and static-site build paths without an explicit migration plan.

## Rights and playback controls
- `lib/maccms-provider.mjs` uses an empty provider configuration by default and requires API/media host allowlists.
- Provider-level approval requires a rights holder, license reference, evidence/documentation URLs, an unexpired license, permitted region, authentication mode, and an allowed playback mode.
- Per-video approval requires source identity, creator, rights/evidence records, future expiry, source and ownership verification, performer-age and performer-consent verification, permitted uses, and region.
- `lib/provider-rights-gate.mjs` fails closed when provider or video approval is absent or invalid.
- `site/watch/source-player.js` checks explicit rights approval, playback enablement, and unexpired rights before playback.
- Candidate providers in `site/providers.json` include pending/reference-only entries. They must remain quarantined until independent rights review is completed.
- The rights importer is validate-only; it does not publish or enable playback.

## CI and deployment findings
1. `.github/workflows/ci.yml` is manual-only (`workflow_dispatch`). It is not a general pull-request CI gate.
2. The current GitHub Pages workflow set includes scheduled/push publishing workflows. These are outside this staging task and must not be triggered or modified here.
3. The latest GitHub Actions run observed for the audited `main` commit failed. The connector did not provide step logs, so the failure cause is unverified.
4. `.github/workflows/deploy-clipviet-pages.yml` expects `site/data/catalog.json` and `site/data/provider-discovery.json` after running `scripts/sync-pages-catalog.mjs`. The current script is a contract/test gate for the Worker-backed site and explicitly rejects a stale static catalog; it does not generate those catalog files. Treat this workflow as inconsistent and do not run it.
5. The `main` branch currently has no branch protection or required status checks. No change was made to branch protection.

## Cloudflare Preview findings
- Existing Pages project: `clipviet-live-preview`, connected to `zskbot/clipviet`.
- Production branch: `main`; Production deployments are disabled.
- Preview deployments use a custom branch allowlist. This staging branch must be added without changing the production branch, production deployment setting, domains, build command, output directory, or environment variables.
- Preview output is `site/`; existing Worker services are separate resources and were not changed.
- The project has no custom domain attached; use only its `pages.dev` Preview URL for this task.

## Required follow-up
- Deploy this branch to Cloudflare Pages Preview and confirm the exact commit, build stages, and HTTP response.
- Verify metadata API and playback API separately; metadata-only rights must never expose media URLs.
- Test the player on iPhone Safari with a controlled, rights-cleared test asset. No candidate-source URL is an acceptable test asset.
- Review the scheduled GitHub Pages workflows separately before any future Production release.

## Change boundaries
- No edits to `main`, no merge, no DNS/custom-domain change, no Production deployment, no paid resources, no new database/storage resources, no secrets or provider approvals changed.
