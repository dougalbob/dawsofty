# Deployment and recovery

Soundvault is designed to run as one Node.js container. SQLite and uploaded product images must live in persistent app data; the audio library is mounted read-only. Do not expose the container directly to the public internet. Put it behind Cloudflare Access, which must validate JWT identity server-side in the app as well as gate the origin.

> The repository includes a GitHub Actions workflow that publishes to GHCR when a version tag such as `v0.1.0` is pushed. The package will be created by the first successful workflow run. Do not install from the Unraid template until that image has been published and verified.

## Configure Cloudflare Access

Create a Cloudflare Access application for the Soundvault hostname and use its audience tag and team issuer when configuring the container:

- `CLOUDFLARE_ACCESS_ISSUER`: HTTPS team issuer URL, for example `https://<team-name>.cloudflareaccess.com` (no path or trailing endpoint).
- `CLOUDFLARE_ACCESS_AUD`: the audience tag for this Access application.
- `SOUNDVAULT_ADMIN_EMAILS`: comma-separated administrator email allowlist.
- `SOUNDVAULT_USER_EMAILS`: optional comma-separated read-only user allowlist.

The application denies production requests if issuer/audience are missing, if the JWT is invalid, or if the validated email is not on either allowlist. Admins can trigger scans and edit product metadata; standard users can browse only. Never accept a role or email from browser-controlled fields. Keep real email addresses and deployment values in the deployment environment, not this public repository.

## Container configuration

| Setting | Default | Purpose |
| --- | --- | --- |
| `SOUNDVAULT_LIBRARY_PATH` | `/library` | Container path of the mounted source directory. |
| `SOUNDVAULT_DATA_DIR` | `/data` | Persistent SQLite and image-storage directory. |
| `SOUNDVAULT_DB_PATH` | `<data dir>/soundvault.sqlite` | Optional database-file override. |
| `SOUNDVAULT_PRODUCT_BOUNDARY` | `leaf` | `leaf` or `archive-folder`. |
| `CLOUDFLARE_ACCESS_ISSUER` | unset | Cloudflare Access JWT issuer. Required in production. |
| `CLOUDFLARE_ACCESS_AUD` | unset | Cloudflare Access application audience. Required in production. |
| `SOUNDVAULT_ADMIN_EMAILS` | unset | Admin allowlist; configure at least one admin. |
| `SOUNDVAULT_USER_EMAILS` | unset | Optional read-only user allowlist. |
| `SOUNDVAULT_DOWNLOAD_BASE_URL` | unset | Optional base URL of a read-only Copyparty server (for example over Tailscale Serve) to show direct `?dl` links on archive files for all signed-in users. |

The image listens on container port `3000`. It sets `PROTOCOL_HEADER=x-forwarded-proto` for HTTPS reverse-proxy origin handling and an 11 MB request-body limit for the 10 MB JPG upload limit. The health endpoint at `/healthz` returns only a liveness status and is exempt from Access JWT checks so Docker can monitor the process.

The library mount should be read-only. Only the app-data mount needs write access. The container runs as the unprivileged `node` user (UID 1000); make sure the host app-data directory is writable by that user.

## Build and run locally

Requires Docker with BuildKit support. The multi-stage build runs Svelte diagnostics, tests, and the production build, then removes development dependencies from the runtime image.

```sh
docker build -t soundvault:local .
```

Run it with a private environment file and placeholder host paths, replacing them only in your deployment environment:

```sh
docker run -d \
  --name soundvault \
  --restart unless-stopped \
  -p 3000:3000 \
  --env-file /path/to/private/soundvault.env \
  -v /path/to/audio-library:/library:ro \
  -v /path/to/persistent-soundvault-data:/data \
  soundvault:local
```

The private environment file should define the Access issuer, audience, and allowlists, plus any non-default product-boundary setting. Do not put real deployment values into a committed `.env` file. `CLOUDFLARE_ACCESS_AUD` is not a signing secret, but keep deployment configuration out of the repository for privacy and operational hygiene.

## Publish an image to GHCR

`.github/workflows/publish-container.yml` builds and publishes the image when a version tag matching `v*` is pushed. It uses the repository-provided `GITHUB_TOKEN` and grants the workflow `packages: write`; no personal access token is required. The first successful run creates the GHCR package and publishes `latest`, the version tag without the `v` prefix, and a commit-SHA tag.

The standard end-to-end release process (create/merge the PR into `main`, bump the minor version, push the `v*` tag from the merged `main` HEAD) is defined in `Handoff.md` under "GitHub publish process" and overrides this section. Review the workflow run after pushing the version tag. Do not push a release tag until the image is intended to go live. Confirm that the published image can be pulled and passes a deployment smoke test before installing it from the Unraid template.

## Unraid

Use `unraid/soundvault.xml` as the generic Docker template. It maps the library to `/library` as read-only and persistent app data to `/data`. Fill in the Cloudflare Access issuer, audience, and email allowlists in Unraid’s container settings. The template references `ghcr.io/dougalbob/dawsofty:latest`; wait until that package tag is actually published and verified before installing it.

After deployment, configure a Cloudflare Tunnel/Access policy for the hostname and make sure forwarded HTTPS information is preserved. Do not bypass the Access gate by exposing an alternate public port. The `3000` port mapping is intended for trusted LAN access and reverse-proxy connectivity.

## Backup and restore

### In-app backups (admin)

Admins use **Admin → Backups** (the profile button at the bottom of the sidebar) to run **Back up now**, choose an automatic schedule (off, 6 h, 12 h, daily, or weekly), and download archives. Each archive is a `.tar.gz` containing a consistent SQLite snapshot (metadata, developers, release groups, tags, settings), the product images, and a manifest. Backups run while the container is running and need no passwords or encryption.

Backup archives are written to `SOUNDVAULT_BACKUP_DIR` (default `data/backups`). The Unraid template sets it to `/library/backups`, mapped read-write to a folder you choose. To keep backups out of the catalogue, create that folder **inside your audio library folder on the host**. The scanner skips it, so archives never appear as products. Mapping the same host folder read-write inside the read-only library mount is what lets the app write there.

Each archive also includes the install-instruction files in `support/`. Restore is not yet automated: extract the archive and copy `soundvault.sqlite`, `images/`, and `support/` into the data directory while the container is stopped.

The app-data directory contains the SQLite database and uploaded JPGs. Back up the entire directory together, not just the database. The mounted audio library is the source of truth for files and does not need to be copied into the Soundvault backup.

For a simple consistent backup, stop the container before copying the data directory:

```sh
docker stop soundvault
tar -C /path/to/appdata -czf /path/to/backups/soundvault-data.tar.gz .
docker start soundvault
```

Restore with the container stopped: replace the contents of the persistent app-data directory from the backup, verify it is writable by UID 1000, then start Soundvault. Keep an off-host copy of backups and test a restore before relying on them. Take a backup before applying an image update because the app runs database migrations at startup.
