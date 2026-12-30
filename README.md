# Soundvault

A product-style catalogue for an audio software archive. The long-term source of truth is a directory mounted from Unraid; product metadata and uploaded images are managed by the app.

## Current status

The app is built on SvelteKit and SQLite, with filesystem scanning, Cloudflare Access JWT validation, admin metadata editing, reusable developer, release-group, and tag management with tag badges, a tag browser with stacking filters, bulk tag editing from the list view (including creating new tags inline), and admin tag curation, per-user product tracking (Pinned and Installed) with personal filters, per-user 1–5 star ratings shown on product cards (a toolbar toggle switches every card between the community average — the default — and your own rating; ratings are entered on the product page and follow the same admin-managed account provisioning as personal tracking), a shared wish list, product and vendor website links, optional GBP valuation, JPG product and grouping-folder cover uploads, manual review/reassignment of metadata for moved or renamed products, and a library metrics page (for all signed-in users) totalling catalogued size overall and by category/developer, the largest products, monthly added/removed growth reconstructed from scan history, and per-scan size snapshots recorded going forward. Installation instructions are written in a small Markdown subset — headings, lists, bold, code and links — and screenshots can be pasted or dragged straight into the editor so they appear inside the steps, can be resized by dragging their corner (keeping the aspect ratio), and open full size when clicked. A topbar theme picker switches between five looks — Studio (default), Synthwave, Tape Deck, Velvet, and Daylight (light) — each defined purely as an override of the shared CSS colour tokens, and the choice persists per browser. A **Recently added** entry in the library navigation lists products by the date they entered the catalogue (not their release date): the ten most recent additions, or every addition since the signed-in user's previous library visit when that is more than ten. A visit is a library load; loads within 30 minutes of each other count as one visit, so refreshing keeps the same list. A production Dockerfile, Unraid template, and deployment/backup guide are included. Versioned container images are published to GHCR by the release workflow; the Unraid template uses the `latest` image tag. Archive delivery is out of scope.

When `SOUNDVAULT_LIBRARY_PATH` is set, the app scans the mounted directory at startup when needed and reconciles it every 24 hours. Admins can request a rescan. Without a configured library, development mode displays illustrative seed data. Production does not substitute the seed catalogue for a missing mount.

## Wish list

Every signed-in user can add a product the library does not have yet (name, product URL and developer, with an optional description) to one shared list. People are shown by the part of their email address before the `@`. Others can choose **I want this too**, and adding a likely duplicate (same URL or name) warns first. The requester can edit or remove their own wish while it is wanted, though only an admin can remove one that others also want.

Admins mark a wish **Available** (optionally with a note and a link to the library product) or **Declined** (with a reason), and can move it back to Wanted. Everyone who asked gets a bell notification. There is no automatic matching against scanned products.

## Run locally

Requires Node.js 22.12 or newer.

```sh
npm install
npm run dev
```

The development server listens on `0.0.0.0` for Arena preview support. Run `npm run check`, `npm test`, and `npm run build` for validation. Run a built app with `npm start`.

To enable the scanner, copy `.env.example` to `.env` and set `SOUNDVAULT_LIBRARY_PATH` to a test library directory and `SOUNDVAULT_DATA_DIR` to a writable data directory. Never commit real deployment paths or identity values. See the example for supported settings.

## Scanner behavior

- Products default to leaf folders containing files; loose files outside a product folder are individual products. `SOUNDVAULT_PRODUCT_BOUNDARY=archive-folder` switches to treating any directory containing a RAR/ZIP archive as a product.
- Archive sizes include case-insensitive `.rar` and `.zip` files, legacy multipart RAR volumes such as `.r00`, and multipart ZIP volumes such as `.z01`.
- Hidden entries and symbolic links are skipped. Filesystem scanning records paths relative to the mounted root, never the host’s absolute mount path.
- A moved/renamed product gets a new active record; the previous record and its metadata remain inactive for future manual review. The scanner does not guess matches.
- If a folder contains multiple distinct archive sets, each set becomes a product. Files sharing a `name.partNN.rar` stem are grouped together; legacy `name.rar` plus `name.rNN` volumes are also grouped. Unrelated loose files in a multi-product archive folder are left out of the catalogue for manual housekeeping.

## Access and deployment

Production requests are denied unless Cloudflare Access JWT verification is configured. Set `CLOUDFLARE_ACCESS_ISSUER`, `CLOUDFLARE_ACCESS_AUD`, `SOUNDVAULT_ADMIN_EMAILS`, and optionally `SOUNDVAULT_USER_EMAILS` on the server. Admins manage metadata and developers; standard users are read-only. `.env.example` contains placeholders only.

The audio library should be mounted read-only. Persist `/data`, which contains the SQLite database and uploaded JPGs. The container listens on port 3000 and exposes `/healthz` for liveness checks. Do not expose it directly to the public internet; use Cloudflare Access and a trusted reverse-proxy/tunnel configuration. Deployment, Unraid, and backup instructions are in [DEPLOYMENT.md](DEPLOYMENT.md). The template is at [unraid/soundvault.xml](unraid/soundvault.xml).

## Project notes

- Product goals and agreed architecture: [DESIGN.md](DESIGN.md)
- Deployment and recovery: [DEPLOYMENT.md](DEPLOYMENT.md)
- Arena environment notes: [Sandbox.md](Sandbox.md)
- Next-session context: [Handoff.md](Handoff.md)

Do not add real private deployment paths, emails, credentials, or other identifying information to this public repository.
