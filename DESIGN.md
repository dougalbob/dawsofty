# Audio Software Inventory — Design

## Product goal
A polished, image-led catalogue for audio software archives stored on an Unraid server. The app runs as a single Docker container, uses SQLite for editable metadata, and is accessible through Cloudflare Zero Trust. The mounted Unraid directory is the source of truth for catalogue structure and archive files.

## Agreed architecture
- **SvelteKit + TypeScript** for the web app and server-side routes.
- **SQLite** in the app container, persisted on a mounted data directory; no separate database service.
- **One container** for the app. Uploaded product images and the database live in persistent storage, not the replaceable container filesystem.
- **Cloudflare Access** is the external access gate. The server must validate Access JWTs; admin and standard-user allowlists are deployment environment variables, never committed values.
- Public container images will be published to GHCR with human-readable release tags (for example, `v0.1.0`) and commit-SHA tags.
- An Unraid Docker template will be provided. Documentation and examples must not expose the user's real host paths, emails, or secrets.

## Source of truth and synchronization
The mounted directory defines the categories, nested grouping folders, product folders/files, archive names, and archive sizes. The app must reconcile it continually so external filesystem changes are reflected without manually editing catalogue records. Use background scanning with a periodic full reconciliation; filesystem watching may be added for lower latency, with periodic scanning retained as a recovery mechanism. Show last successful scan status.

A product is the lowest-level folder containing files, or a single file where there is no product folder. Intermediate directory levels are dynamic, not hard-coded; categories and subcategories can be added or renamed without code changes. The catalogue browser should present the discovered hierarchy and products in a useful way.

Filesystem-derived fields:
- Product and folder display names and relative location
- File list
- Total archive size, calculated from archive files belonging to the product (including multipart files)

App-managed product metadata:
- Optional product-card image (JPG)
- Additional description
- Installation instructions
- Software date/version date
- Reusable developer record and developer website
- One or more related URLs (e.g. demonstrations)

A future download feature is not decided and is out of scope for the initial build. Avoid coupling catalogue browsing to direct file downloads so a separate delivery method can be evaluated later.

## Identity and reconciliation
Persist an app-generated product ID so edits remain associated with a product across ordinary scans. A path is not a durable identity: when a folder/file is renamed or moved, reconciliation should preserve metadata when a match is reliable, and must not silently assign metadata in ambiguous cases. Keep unmatched metadata recoverable for admin review rather than destructively deleting it. Filesystem removals should be reflected in the active catalogue.

## Users and permissions
- Standard users: browse/search the catalogue and view product details; no edits.
- Admins: edit app-managed product metadata and images, and manage reusable developer records.
- Role membership comes from server-side environment configuration. Never trust a role or email supplied by browser code without validating the Cloudflare Access identity.

## Interface direction
A clean, organized, product-website feel inspired by the linked Native Instruments collection page, with a dark theme included from the beginning. Use shared theme tokens so additional themes can be added without reworking page components. Keep animation restrained. Prioritize category navigation, search, image-led product cards, clear detail pages, and an alternate compact/list presentation where useful.

## Documents and repository privacy
Maintain `Sandbox.md` for Arena environment issues and resolutions, and `Handoff.md` as an AI-oriented end-of-session summary. Public docs use generic mount examples and placeholder environment values only; never record private host paths, real email addresses, credentials, or other identifying deployment details.

## Out of scope / still open
- Archive downloads / external download-container integration
- Whether filesystem watching is needed in addition to periodic scanning
- Exact scan interval and behavior for ambiguous rename/move matches
- Backup/export and recovery workflow
- Fine-grained scan error handling and admin review UX
- Whether the list view should be grouped by category, sorted by category, or offer both
- Additional fields beyond those agreed above
