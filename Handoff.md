# AI Handoff

## Project
Soundvault (`dougalbob/dawsofty`): a product-style catalogue for audio software archives stored on an Unraid server.

## Session / delivery status
- Current working branch is `arena/8316d59a-dawsofty` (branched from `b477fc7956e58785ba3f69db0d754ec840b8193a` on `main`). Do not rename or switch branches.
- Delivery PR: [#3](https://github.com/dougalbob/dawsofty/pull/3), titled “Build Soundvault catalog and deployment foundation.” It is the PR for the app, docs, tests, and packaging completed in this branch.
- PR [#3](https://github.com/dougalbob/dawsofty/pull/3) was merged into `main` on 2026-12-19 using a merge commit (`db37afe500e96416fc0675161c70517258a13c4c`). GitHub reported no configured status checks; local validation results are recorded below.
- The user will continue in a new Arena session. Resume with Docker-enabled image verification and remaining route-level authorization coverage. Do not publish an image without the user's confirmation.

## Agreed product and architecture decisions
- The mounted Unraid directory is the source of truth for categories, hierarchy, products, filenames, and archive sizes.
- Product-boundary detection is configurable. Default: leaf folders containing files are products; loose files without a product folder are individual products. `archive-folder` is the alternate rule.
- Run a full background scan every 24 hours and provide an admin-triggered rescan control. Filesystem watching is not part of the initial policy.
- Archive-size totals count case-insensitive `.rar` and `.zip` files, including legacy multipart RAR (`.rNN`) and ZIP (`.zNN`) volumes.
- Do not automatically transfer metadata when a product path changes. Keep unmatched metadata recoverable for manual admin review/reassignment.
- App-managed metadata: JPG image, description, installation instructions, software date/version, reusable developer record and website, and multiple related URLs.
- Standard users browse and view; admins edit metadata/images and manage developers. Role checks are server-side and validate Cloudflare Access identity/JWT. Role allowlists are deployment environment configuration, never committed values.
- Target: SvelteKit + TypeScript, SQLite, one Docker container, persistent database/image storage, and a generic Unraid template.
- Archive downloads are deferred. Visual direction: clean product-site feel, dark theme, shared theme tokens, restrained animation.
- Repository is public. Never commit real Unraid paths, emails, secrets, keys, or other identifying deployment details.

## Current repository status
- SvelteKit + Svelte uses the Node adapter. The catalogue reads database-backed inventory when a library is configured; without one, development uses illustrative seed data and production remains empty.
- SQLite stores products, metadata, reusable developers, scan history, and inactive unmatched records. Schema migrations are initialized on startup.
- The scanner supports `leaf` and `archive-folder` modes. It skips hidden entries and symlinks, totals RAR/ZIP and multipart `.rNN`/`.zNN` files, preserves records on failed scans, and runs at startup when a successful scan is older than 24 hours, then daily.
- Product IDs remain stable while relative paths remain stable. Path changes do not transfer metadata automatically; old records remain inactive for admin review.
- Production requests fail closed unless Cloudflare Access JWT validation is configured and the validated identity is on an admin or standard-user allowlist. Admin APIs require the admin role and same-origin mutations.
- Admin UI and APIs support persistent product metadata, reusable developer CRUD, JPG upload/removal (10 MB limit), and manual metadata reassignment. In development, users without an Access identity can still use the sample editor, but sample edits remain browser-local. Production standard users are read-only.
- A production `/healthz` endpoint is available to container health checks without Access identity. `Dockerfile` uses a multi-stage Node 22 build and includes Svelte checks, tests, and production build; Docker was unavailable in the implementation environment, so the image has not been built or verified.
- `.dockerignore`, `unraid/soundvault.xml`, and `DEPLOYMENT.md` are present. The template points to a future GHCR `latest` package that is not yet published or verified. Deployment and backup guidance is documented. No production image has been published.

## Immediate next steps
1. Validation after JWT, health, Docker, and documentation changes passed: `npm run check` (0 warnings/errors), `npm test` (14/14), `npm run build`, `npm audit` (0 vulnerabilities), `git diff --check`, Unraid XML parse, and production smoke test (`/healthz` 200; unauthenticated `/` correctly 503).
2. Docker CLI is not installed here, so the image build/runtime is still unverified. Before release, build the image in a Docker-enabled environment and test persistence, health checks, Access-protected routes, and Unraid template operation.
3. Consider expanding route-level tests for image-route authorization and broader admin endpoint denial if current coverage leaves gaps; current route tests cover product metadata admin authorization and cross-origin mutation denial.
4. Do not publish a production image until setup is ready and the user confirms that milestone.

## Session preference
Warn the user if context is becoming tight.
