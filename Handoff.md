# AI Handoff

## Project
Soundvault (`dougalbob/dawsofty`): a product-style catalogue for audio software archives stored on an Unraid server.

## GitHub publish process (authoritative — overrides all other docs)

When the user says "publish end to end on github", do the whole sequence without asking or deliberating:

1. Create the PR for the current arena branch and merge it into `main` (merge commit, per repository convention).
2. Bump the version in `package.json` with a **minor** increment (`npm version minor --no-git-tag-version`, e.g. `0.4.0` → `0.5.0` → `0.6.0`). **Always** increment this way, regardless of the size of the PR(s) — never deliberate about patch vs minor.
3. Push the new version tag (e.g. `v0.5.0`) from the merged `main` HEAD. GitHub Actions (`.github/workflows/publish-container.yml`) then automatically publishes the container image with the version tag, `latest`, and the commit-SHA tag. No further action is needed.

This instruction overrides any other directive in the documentation (including older release wording in this file and `DEPLOYMENT.md`).

## Session / delivery status
- Current working branch is `arena/78f33cf2-dawsofty` (branched from `f41eb7fc239c656cd5326d3917f4049c0a93051d` on `main`, the v0.8.0 release merge). Do not rename or switch branches. Package version is 0.8.0; it is not bumped until the user asks to publish.
- Latest work: bulk tag editing from the list view (issue #28 follow-up) — multi-select with a select-all header checkbox and a bottom action bar offering Add tags / Remove tags across the selected products. The tag box lists matching tags as clickable chips and offers **+ Create** for names that do not exist yet; the API creates missing tags during the same transaction and reports them back (`created` in the response). Earlier in this line: product tags with badges, the sidebar Tags browser with stacking filters, search-as-you-type tag picker in the edit modal, and the **Admin → Tags** panel.
- The `docs/install-guides/` SDX/EZD expansion install guide (Markdown, Word, and HTML preview) was cherry-picked from PR #27 into this branch's delivery PR.
- Release: package version bumped to 0.8.0 in the delivery PR (issue #28 tags work plus the install guide). The PR was merged into `main` with a merge commit, then tag `v0.8.0` was pushed from the merged `main` HEAD so the publish workflow builds the 0.8.0 container image. No further version bump is pending.
- Delivery PR: [#16](https://github.com/dougalbob/dawsofty/pull/16), "Add product-sized folder cards with branded cover images", merged into `main` on 2026-12-20 via merge commit `93ca84c52240a09aae45468169e6e2d1571a1f76` (repository convention).
- Release: tag `v0.4.0` was pushed from the merged `main` HEAD; publish workflow run `50608880287` completed successfully and published `ghcr.io/dougalbob/dawsofty` tags `0.4.0`, `latest`, and the sha tag. The Unraid template pulls `latest`, so the user's remaining step was "Update" in Unraid. The run emitted only a cosmetic Node 20 GitHub Actions deprecation annotation.
- The user has already renamed the Unraid grouping folder to "Neural DSP" and manually reassigned the affected metadata; they confirmed it was simpler than expected. A bulk "match by name" reassignment helper is therefore not wanted unless the user asks for it later.

## Agreed product and architecture decisions
- The mounted Unraid directory is the source of truth for categories, hierarchy, products, filenames, and archive sizes.
- Product-boundary detection is configurable. Default: leaf folders containing files are products; loose files without a product folder are individual products. `archive-folder` is the alternate rule.
- Run a full background scan every 24 hours and provide an admin-triggered rescan control. Filesystem watching is not part of the initial policy.
- Archive-size totals count case-insensitive `.rar` and `.zip` files, including legacy multipart RAR (`.rNN`) and ZIP (`.zNN`) volumes.
- Do not automatically transfer metadata when a product path changes. Keep unmatched metadata recoverable for manual admin review/reassignment. Product identity is the relative path, so renaming any ancestor folder on Unraid creates new product records and leaves the old ones (with metadata) inactive in "Metadata review".
- App-managed metadata: JPG image, description, installation instructions, software date/version, reusable developer record and website, and multiple related URLs, plus multiple reusable product tags.
- Product tags (issue #28): reusable `tags` records with a `product_tags` join table, so products can cross category boundaries and be filtered by tag. Products keep up to 20 tags each. Tags are picked search-as-you-type in the edit modal; a new name is only added to the shared tag list when the admin confirms it. Admins manage (add, rename, remove) tags from the **Admin → Tags** panel. Seeded starter tags come from the issue list, seeded once by schema migration 8 so later deletions stick.
- Bulk tag editing (issue #28 follow-up): in the library list view, admins tick products (or the header checkbox to select every visible result) and a bar appears at the bottom with Add tags / Remove tags, a search-as-you-type tag picker, and Add/Remove actions plus Cancel. Only tags are offered in bulk — no delete or metadata bulk edit, since deletions stay a manual server-side task. `POST /api/admin/tags/bulk` (`bulkApplyProductTags` in `src/lib/server/tags.js`) applies the same add/remove across up to 500 products, skips untouched products, reports `updated`/`unchanged`/`missing`, and enforces the 20-tag cap per product. The bar only shows selected products from the current filter; selections clear when leaving the view or switching to grid.
- Tag browsing (issue #28 follow-up, user feedback): the full tag list is never pinned above the results — with 50+ tags that would be clutter. Instead there is a **Tags** item in the sidebar that opens a tag directory (name + product count); clicking tags stacks AND-filters and drills down to the products carrying all of them. Tag badges on product cards toggle the same stack in place, the detail view's badges jump into the Tags section with that tag applied, and only the active filters are shown ("Filtered by …" + Clear all). The search box doubles as tag search: matching tag names are searchable in the haystack and a "Matching tags" strip appears under the toolbar while typing, so no permanent tag row is needed.
- Grouping-folder cards: agreed to sit in the same grid as products (listed first), reuse the product-card frame, show an optional admin-uploaded branded JPG cover, and fall back to an automatic mosaic of up to four child-product images when no cover is set. The admin upload control is a small "✎ Folder image" button next to the breadcrumbs after drilling into the folder — deliberately unobtrusive.
- Standard users browse and view; admins edit metadata/images and manage developers. Role checks are server-side and validate Cloudflare Access identity/JWT. Role allowlists are deployment environment configuration, never committed values.
- Target: SvelteKit + TypeScript, SQLite, one Docker container, persistent database/image storage, and a generic Unraid template.
- Archive downloads are deferred. Visual direction: clean product-site feel, dark theme, shared theme tokens, restrained animation.
- Repository is public. Never commit real Unraid paths, emails, secrets, keys, or other identifying deployment details.

## Current repository status
- SvelteKit + Svelte 5 uses the Node adapter. The catalogue reads database-backed inventory when a library is configured; without one, development uses illustrative seed data and production remains empty.
- SQLite stores products, metadata, reusable developers and release groups, tags (`tags` + `product_tags`), `folder_images`, scan history, and inactive unmatched records. Schema migrations are initialized on startup (`folder_images` added as schema version 5, tags as schema version 8).
- The scanner supports `leaf` and `archive-folder` modes and runs at startup when a successful scan is older than 24 hours, then daily.
- Folder cover images (this session): new `folder_images` table keyed by normalized folder path; `PUT /api/admin/folders/image` (admin + same-origin, JPG ≤ 10 MB, replace/remove, validates the folder exists in the active catalogue); `GET /api/folders/image?path=…` serves the bytes; `/api/catalog` and the page load expose a `folderImages` map. `App.svelte` renders folder cards inside `.product-grid` (and as leading rows in list view) with cover → single-image → mosaic → glyph fallback, and a small admin-only modal for upload/remove. Folder images are path-keyed, so an Unraid folder rename also orphans the cover (re-upload after rename).
- The multipart form reader was extracted to `src/lib/server/uploads.js` and is shared by the product and folder image admin routes.
- Currency: admins set one EUR → GBP rate in the admin "Currency rate" panel (`settings` table, `/api/admin/settings`, admin-only). In the product editor, admins type a euro amount into "Current value (£GBP)" and press € to convert it to whole pounds (rounded to the nearest pound, `src/lib/currency.js`).
- Admin page (issue #21): the profile button at the bottom of the sidebar opens **Admin** (admin only) with tabs for Currency rate, Release groups, Tags, and Backups. The Currency rate and Release groups items moved off the sidebar. Manage developers stays in the sidebar.
- Backups (issue #22): `src/lib/server/backup.js` takes an online SQLite snapshot, verifies it, copies `images/`, and writes `soundvault-backup-<UTC>.tar.gz` (one run at a time). Admin endpoints: `GET/POST /api/admin/backups`, `PUT /api/admin/backups/schedule`, `GET /api/admin/backups/[name]` (download). A scheduler checks every 15 min and runs backups at the chosen frequency. `SOUNDVAULT_BACKUP_DIR` sets the folder; the scanner skips it. Restore and retention/pruning are not implemented yet.
- Product fields (issue #24): "Tested successful install" (checkbox, shown as ✓ Approved) and "Version date checked" (UK date). The date rule (today or within the last month) applies only when the date is first added or changed; validation is in `src/lib/version-check.js` and shared by the browser and the server.
- Install-instruction files (issue #25): admins attach PDF or TXT files (10 MB max, several per product) in the edit modal. Files are stored in app data under `support/`, served by `GET /api/products/[id]/support/[fileId]` to all users, and named "<product name> install instructions-NN.ext". They are included in backups and carried over on unmatched-metadata reassignment.
- Admin UI and APIs support persistent product metadata, reusable developer CRUD, JPG upload/removal (10 MB limit), manual metadata reassignment, and folder cover images. In development, users without an Access identity get the sample editor with browser-local edits; admin-only server mutations (including folder image upload) are hidden or fail closed with 503.
- A production `/healthz` endpoint is available. `Dockerfile` uses a multi-stage Node 22 build whose build stage runs `check`, `test`, and `build`; the image is built and published by CI (run `50608880287` for v0.4.0), but container runtime has not been smoke-tested in a Docker-enabled environment.
- Production image `ghcr.io/dougalbob/dawsofty:latest` (v0.4.0) has been published.

## Validation (this session)
- `npm run check` (0 errors/warnings), `npm test` (55/55, including 15 tag tests covering migration seeding, validation, catalogue output, unmatched reassignment, admin tag routes, and bulk add/remove with cap enforcement), `npm run build`, `git diff --check` all pass.
- `npm install` in Arena requires `npm_config_nodedir=/usr/local` (nodejs.org header downloads are blocked) — recorded in `Sandbox.md`.
- Manual SSR smoke test of the demo catalogue confirmed tag badges, the sidebar Tags entry, and the list-view selection checkboxes render server-side; admin routes still fail closed (503) without Cloudflare Access.

## Immediate next steps
1. Review the tags feature in the deployed app once published: admins tag each product from the edit modal (search-as-you-type, "+ Add" for genuinely new names) and curate the shared list in **Admin → Tags**.
2. Do NOT build a bulk same-name metadata reassignment helper unless the user asks again: they renamed the folder and reconciled the metadata manually and found it simple.
3. Container runtime remains untested in a Docker-enabled environment; if a problem is reported, debug with the latest published image first.
4. Tag workflow questions still open from issue #28 (later discussion): whether tags need grouping/aliases or a cap on the overall tag list, and whether tag badges should be reorderable.
5. Future releases: follow the "GitHub publish process" section at the top of this file (PR → merge to `main` → minor version bump → push `v*` tag; Actions publishes automatically). GitHub Actions currently emit a Node 20 deprecation annotation (cosmetic) — consider upgrading `actions/checkout` and the docker actions when convenient.

## Session preference
Warn the user if context is becoming tight.
