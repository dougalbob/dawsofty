# AI Handoff

## Project
Soundvault (repo: `dougalbob/dawsofty`): a product-style catalogue for audio software archives stored on an Unraid server.

## Branch and collaboration
- Continue on current branch `arena/a3931c9c-dawsofty`; do not switch branches.
- User explicitly authorized the current agent and subsequent agents to create and merge PRs.
- User wants the Arena agent to handle the eventual first production image and GHCR publication end-to-end: build, tag/version, publish, and provide deployment guidance. Do not publish until the image and deployment setup are ready and the user has asked to proceed (or confirms that milestone).

## Agreed product/architecture decisions
- The Unraid directory is the source of truth for category hierarchy, folders, products, filenames, and archive sizes.
- The app should continually reconcile the mounted directory; background scanning with periodic reconciliation is the baseline. Filesystem watching may be added with periodic recovery scans.
- Products are the lowest folder or single files without a product folder. Categories and intermediate levels are dynamic.
- Product metadata: JPG image, description, installation instructions, software date/version, reusable developer record and website, and multiple related URLs (e.g. demos).
- Product IDs should survive scans. On moves/renames preserve metadata only when the match is reliable; avoid silently assigning metadata in ambiguous cases.
- Admins can edit product metadata/images. Standard users are read-only.
- Cloudflare Access will gate the eventual app; validate identity/JWT server-side. Role allowlists must be deployment environment variables, never committed.
- Target architecture: SvelteKit + TypeScript, SQLite, one Docker container, persistent data/image storage, generic Unraid XML template.
- Archive downloads are deferred; do not include them in current scope.
- Visual direction: clean, organized, product-site feel, dark theme and modular theme tokens.
- Repository is intended to be public. Do not commit real Unraid host paths, emails, secrets, keys, or other identifying deployment information.

## Current repo status
- `DESIGN.md` records the product and architecture decisions.
- `Sandbox.md` records Arena environment issues (none encountered so far).
- `Handoff.md` is the handoff for this session.
- A Vite + Svelte SPA visual prototype is implemented, not the final agreed SvelteKit/server app.
- Seed data has 18 representative sample products based on the user's tree (not a complete inventory), and dynamic-looking top-level category navigation.
- UI has search, grid/list, product details, developer/vendor view grouped by developer, clickable developer name filters, size/date metadata, and a product edit modal for JPG, description, installation instructions, software date/version, developer, website, and multiple URLs.
- Prototype edits save only in browser localStorage. This is **not** production admin authorization or durable persistence; there is no database, scanner, Cloudflare auth, or download endpoint yet.
- `npm run build` passes. Dev preview server has been running on port 5173 as `Soundvault catalogue preview` (process may or may not survive across Arena sessions; check before launching another).
- `.gitignore` excludes node_modules, dist, env files, and sqlite db files.

## Next steps
1. Confirm visual direction and finish any prototype UX feedback.
2. Move from client-only Vite SPA to agreed server-capable SvelteKit architecture as needed.
3. Implement SQLite schema/migrations for products, developers, metadata, and scan state.
4. Implement configurable mounted-directory scan/reconciliation; dynamic hierarchy, safe rename/move matching, scan status, and recursive archive size aggregation.
5. Implement server-side admin metadata/image endpoints and standard-user read-only access.
6. Integrate Cloudflare Access JWT verification and role mapping, without insecure client-side role toggles.
7. Add automated tests for scan additions/renames/removals, metadata preservation, image validation, and authorization.
8. Add multi-stage production Docker build, generic Unraid XML template, safe example configuration, and deployment/backup guidance.
9. At the first image-release milestone, handle container build, semantic version tag plus commit-SHA tag, GHCR publication, and verification end-to-end. Do not expose secrets in files/logs/docs.
10. Update `Sandbox.md` and this handoff at session end; run build/tests and review diff before creating a PR. User has authorized PR creation and merge.
