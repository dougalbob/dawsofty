# AI Handoff

## Project
Soundvault (`dougalbob/dawsofty`): a product-style catalogue for audio software archives stored on an Unraid server.

## Session / delivery status
- Current working branch is `arena/206c3238-dawsofty` (branched from `7ed520e2e2493bf992debee655497038aa70c2af` on `main`). Do not rename or switch branches.
- This session implemented grouping-folder cards with branded cover images (see below) and bumped the package version to 0.4.0.
- Delivery PR: [#16](https://github.com/dougalbob/dawsofty/pull/16), "Add product-sized folder cards with branded cover images", opened from this branch this session. The merge uses a merge commit (repository convention).
- Release convention: after the merge, push tag `v0.4.0` from the merged `main` HEAD to trigger `.github/workflows/publish-container.yml`, which publishes `ghcr.io/dougalbob/dawsofty:latest` (plus semver and sha tags) — the tag the Unraid template pulls. Previous releases (v0.3.0–v0.3.4) used tags only, with no GitHub release objects.
- The user has already renamed the Unraid grouping folder to "Neural DSP" and manually reassigned the affected metadata; they confirmed it was simpler than expected. A bulk "match by name" reassignment helper is therefore not wanted unless the user asks for it later.

## Agreed product and architecture decisions
- The mounted Unraid directory is the source of truth for categories, hierarchy, products, filenames, and archive sizes.
- Product-boundary detection is configurable. Default: leaf folders containing files are products; loose files without a product folder are individual products. `archive-folder` is the alternate rule.
- Run a full background scan every 24 hours and provide an admin-triggered rescan control. Filesystem watching is not part of the initial policy.
- Archive-size totals count case-insensitive `.rar` and `.zip` files, including legacy multipart RAR (`.rNN`) and ZIP (`.zNN`) volumes.
- Do not automatically transfer metadata when a product path changes. Keep unmatched metadata recoverable for manual admin review/reassignment. Product identity is the relative path, so renaming any ancestor folder on Unraid creates new product records and leaves the old ones (with metadata) inactive in "Metadata review".
- App-managed metadata: JPG image, description, installation instructions, software date/version, reusable developer record and website, and multiple related URLs.
- Grouping-folder cards: agreed to sit in the same grid as products (listed first), reuse the product-card frame, show an optional admin-uploaded branded JPG cover, and fall back to an automatic mosaic of up to four child-product images when no cover is set. The admin upload control is a small "✎ Folder image" button next to the breadcrumbs after drilling into the folder — deliberately unobtrusive.
- Standard users browse and view; admins edit metadata/images and manage developers. Role checks are server-side and validate Cloudflare Access identity/JWT. Role allowlists are deployment environment configuration, never committed values.
- Target: SvelteKit + TypeScript, SQLite, one Docker container, persistent database/image storage, and a generic Unraid template.
- Archive downloads are deferred. Visual direction: clean product-site feel, dark theme, shared theme tokens, restrained animation.
- Repository is public. Never commit real Unraid paths, emails, secrets, keys, or other identifying deployment details.

## Current repository status
- SvelteKit + Svelte 5 uses the Node adapter. The catalogue reads database-backed inventory when a library is configured; without one, development uses illustrative seed data and production remains empty.
- SQLite stores products, metadata, reusable developers, `folder_images`, scan history, and inactive unmatched records. Schema migrations are initialized on startup (`folder_images` added as schema version 5).
- The scanner supports `leaf` and `archive-folder` modes and runs at startup when a successful scan is older than 24 hours, then daily.
- Folder cover images (this session): new `folder_images` table keyed by normalized folder path; `PUT /api/admin/folders/image` (admin + same-origin, JPG ≤ 10 MB, replace/remove, validates the folder exists in the active catalogue); `GET /api/folders/image?path=…` serves the bytes; `/api/catalog` and the page load expose a `folderImages` map. `App.svelte` renders folder cards inside `.product-grid` (and as leading rows in list view) with cover → single-image → mosaic → glyph fallback, and a small admin-only modal for upload/remove. Folder images are path-keyed, so an Unraid folder rename also orphans the cover (re-upload after rename).
- The multipart form reader was extracted to `src/lib/server/uploads.js` and is shared by the product and folder image admin routes.
- Admin UI and APIs support persistent product metadata, reusable developer CRUD, JPG upload/removal (10 MB limit), manual metadata reassignment, and folder cover images. In development, users without an Access identity get the sample editor with browser-local edits; admin-only server mutations (including folder image upload) are hidden or fail closed with 503.
- A production `/healthz` endpoint is available. `Dockerfile` uses a multi-stage Node 22 build; Docker was unavailable in the implementation environment, so the image has not been built or verified.
- No production image has been published.

## Validation (this session)
- `npm run check` (0 errors/warnings), `npm test` (24/24, including 3 new folder-image route tests), `npm run build`, `git diff --check` all pass.
- `npm install` in Arena requires `npm_config_nodedir=/usr/local` (nodejs.org header downloads are blocked) — recorded in `Sandbox.md`.
- Manual SSR smoke test against a temp library confirmed: folder card in the unified grid with 3-image mosaic, breadcrumbs row with the admin button when drilled in, product images retained inside the folder, list-view folder row, and the admin endpoint failing closed (503) without Cloudflare Access.

## Immediate next steps
1. Review and commit/push this session's changes; open a PR from the current branch if the user asks.
2. User renames the Unraid folder to "Neural DSP" and triggers a rescan; the affected Neural products appear under "Metadata review" for manual reassignment. Decide afterwards whether a bulk same-name reassignment helper is wanted.
3. The "✎ Folder image" button only appears for the deployed admin role (Cloudflare Access), not in the local preview — explain this if the user cannot see it in the Arena preview.
4. Docker image build/runtime remains unverified; do not publish a production image without the user's confirmation.

## Session preference
Warn the user if context is becoming tight.
