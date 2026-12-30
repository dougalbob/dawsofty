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
The mounted directory defines the categories, nested grouping folders, product folders/files, archive names, and archive sizes. When a directory contains multiple distinct archive sets, each set becomes a product; `name.partNN.rar` and legacy `name.rar`/`name.rNN` volumes group by exact base name. Unrelated loose files in such multi-product folders are left out of the catalogue for manual organization. The app must reconcile it continually so external filesystem changes are reflected without manually editing catalogue records. The initial policy is a full background scan every 24 hours, with an admin-triggered rescan control; filesystem watching is not part of the initial policy. Show scan status and the time of the last successful scan.

Product-boundary detection must be configurable rather than hard-coded to one folder depth. Initial default: a leaf folder containing files is a product; a loose file without a product folder is a product on its own. The alternate `archive-folder` rule treats any directory containing a RAR/ZIP archive as a product. In the `IRs/<IR type>/<product>` hierarchy, the folder directly below an IR type is the product boundary; include any files beneath that product folder. Intermediate directory levels are dynamic; categories and subcategories can be added or renamed without code changes. The catalogue browser drills into the discovered hierarchy and products.

Filesystem-derived fields:
- Product and folder display names and relative location
- File list
- Total archive size, calculated from RAR (`.rar`) and ZIP (`.zip`) files belonging to the product, including legacy multipart RAR (`.rNN`) and ZIP (`.zNN`) volumes (case-insensitive extension matching)

App-managed product metadata:
- Optional product-card image (JPG)
- Additional description
- Installation instructions written in a small Markdown subset (headings, bold/italic, inline and fenced code, bullet and numbered lists, quotes, links, and uploaded screenshots shown inside the steps), plus optional attached install-instruction files (PDF, TXT or JPG)
- Version date (calendar date, displayed dd/mm/yyyy)
- Reusable developer record and vendor website, shared across products by the same developer
- Product-specific website URL
- Reusable release-group record
- Multiple reusable tags (badges on cards, browsed from a sidebar Tags section with stacking filters, searchable from the search box, applied in bulk from the list view, managed from the Admin panel)
- Optional current value in GBP
- One or more related URLs (e.g. demonstrations)

The product detail view places the product image above all product text, preserves its aspect ratio within a responsive frame, and shows installation instructions expanded by default (they can still be collapsed), rendered from the Markdown subset with screenshots in place and clickable to enlarge. The developer and release group values are links that open the library filtered to that value, shown as a removable "Filtered by" chip.

Grouping folders appear as cards in the same grid as products, listed first. A folder card can carry an optional app-managed branded cover image (JPG, admin upload); without one it falls back to a collage of its products' images. Clicking a folder card drills into it, where the products keep their own individual images.

Archive delivery remains external (a read-only Copyparty server); Soundvault does not proxy archive bytes. When direct archive links are enabled, clicking an archive link records a product-level download start for the authenticated account. Repeated part clicks for a multipart archive are deduplicated per account and product for 30 minutes, so downloading all parts counts as one start. This is a start/click metric, not proof that the external server completed the download. Admins see the product total and their own count; standard users see only their own count.

## Installation instructions
Instructions are stored as text in a deliberately restricted Markdown subset, rendered by `src/lib/instructions.js`. Raw HTML is never accepted: every construct is rebuilt from escaped text, links accept only `http`/`https` without embedded credentials, and images accept only screenshots uploaded to the product. Tables and external images are not supported. Older plain-text instructions still render unchanged, because a single line break is kept as a line break rather than being collapsed.

Screenshots are stored beside the downloadable install files in the app data `support/` folder and in the same `product_support_files` table, distinguished by a `usage` column (`attachment` or `inline`). They are therefore included in backups and carried over by unmatched-metadata reassignment without extra plumbing. A product may hold at most 24 screenshots of 10 MB each, JPG or PNG; PNG is allowed only for inline screenshots while attachments stay PDF/TXT/JPG. Each screenshot is served to signed-in users from `/api/products/[id]/instructions/[fileId]` with `Content-Disposition: inline` and immutable caching, while `/api/products/[id]/support/[fileId]` continues to serve downloads. Instructions reference a screenshot as `![alt text](img:<fileId>)`; the editor inserts the token, and a reference to a deleted screenshot renders as "Screenshot removed" rather than a broken image.

The product editor offers Write and Preview tabs, a formatting toolbar, and paste-or-drag uploading: a pasted or dropped screenshot is uploaded and its token inserted at the cursor. In the Preview tab a screenshot carries a corner grip (and a width label once resized): dragging it changes the displayed width while keeping the aspect ratio, and double-clicking returns the screenshot to full width. The width is stored in the token as a percentage of the instruction column — `![alt](img:<fileId>@45%)` — never as a pixel size, so a guide stays proportional on a phone and on a wide desktop, and only the displayed size changes: the stored file is untouched and the detail view's lightbox still opens it at full resolution ("Open original" opens the file on its own). Full width is the default and is written without a suffix; widths outside 5–99% fall back to full width. The 12,000-character instruction limit is unchanged.

## Identity and reconciliation
Persist an app-generated product ID so edits remain associated with a product across ordinary scans. A path is not a durable identity. Do not automatically transfer metadata when a product's path changes; keep unmatched metadata recoverable for an admin to review and reassign manually rather than destructively deleting it. Filesystem removals should be reflected in the active catalogue.

## Users and permissions
- Standard users: browse/search the catalogue and view product details; no edits. They can raise and edit their own installation/stability support tickets (including OS, R2R tools check when applicable, description, and JPG screenshots) and receive in-app notifications via the topbar bell icon.
- Admins: edit app-managed product metadata and images, manage reusable developer records, review user-raised tickets and self-raised reminder tickets under **Admin → Tickets**, and send status updates/responses that notify ticket owners in-app. The notification schema also supports future announcement/general messages without push notifications or chat threads.
- Role membership comes from server-side environment configuration. Never trust a role or email supplied by browser code without validating the Cloudflare Access identity.
- Star ratings: accounts provisioned for personal tracking (either role) rate products 1–5 stars from the product detail page. Product cards show five small stars in the footer — lit count only, never a number in a star — and a toolbar toggle (default **Community**) switches every card between the community average and the viewer's own rating; the choice persists per browser. Averages round to the nearest whole star with the exact average and rating count in the tooltip, and because a viewer's rating counts toward the average, a product rated only by them already averages to their own rating. Unrated products show dim placeholder stars.

## Wish list
One shared list of products that are wanted but not yet held. All users add to it and join existing wishes; only admins change status (Wanted, Available, Declined). Matching wishes to scanned products is deliberately manual: an admin may optionally link a library product when marking a wish Available. Only the part of an email address before the `@` is sent to the browser.

## Interface direction
A clean, organized, product-website feel inspired by the linked Native Instruments collection page, with a dark theme included from the beginning. Use shared theme tokens so additional themes can be added without reworking page components. Keep animation restrained. Prioritize category navigation, search, image-led product cards, clear detail pages, and an alternate compact/list presentation where useful.

All chrome colours live in the shared token set defined in `src/app.css` (`:root`), and each theme is a `[data-theme]` block overriding those tokens — no component rework is needed to add one. A topbar picker (◐) offers the shipped themes: Studio (default), Synthwave, Tape Deck, Velvet, and Daylight (light). The choice persists in `localStorage` (`soundvault-theme`) and is applied before first paint by an inline script in `src/app.html`. Product-art gradients, glyph scrims, the installed ribbon, and avatar chips are deliberate fixed artwork, not themed. New themes should keep the same structure: every token in the Studio block must be defined.

## Documents and repository privacy
Maintain `Sandbox.md` for Arena environment issues and resolutions, and `Handoff.md` as an AI-oriented end-of-session summary. Public docs use generic mount examples and placeholder environment values only; never record private host paths, real email addresses, credentials, or other identifying deployment details.

## Out of scope / still open
- Proxying archive downloads / external download-container integration
- Backup/export and recovery workflow
- More detailed scan error reporting and audit/history for admin review actions
- Whether the list view should be grouped by category, sorted by category, or offer both
- Additional fields beyond those agreed above
- Sharing one instruction guide across many products (the family-wide drum-expansion case), Markdown tables, and images hosted outside the app
