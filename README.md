# Soundvault

A product-style catalogue for an audio software archive. The long-term source of truth is a directory mounted from Unraid; product metadata and uploaded images will be stored by the app.

## Current status
The current build is an Arena UI prototype with representative seed data based on the supplied directory tree. It demonstrates top-level category navigation, a developer/vendor view grouped by developer, clickable developer names that filter the library, search, grid/list layouts, product details, archive size fields, and an edit form for JPG image, description, installation instructions, date/version, developer, developer website, and multiple related URLs. Prototype edits are stored in browser localStorage only. This is not production admin access: it does **not yet** scan a directory, use SQLite, provide server-side role checks, authenticate users, or serve archive files.

## Run locally
Requires Node.js 20 or newer.

```sh
npm install
npm run dev
```

The development server listens on `0.0.0.0` for Arena preview support. Create a production bundle with `npm run build`.

## Project notes
- Design and agreed architecture: [DESIGN.md](DESIGN.md)
- Arena environment notes: [Sandbox.md](Sandbox.md)
- Next-session context: [Handoff.md](Handoff.md)

Seed data is illustrative and should not be treated as a complete inventory. Do not add real private deployment paths, emails, credentials, or other identifying information to this public repository.
