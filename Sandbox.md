# Arena Sandbox Notes

Record only general Arena development-environment issues and resolutions here. Do not put private Unraid paths, real email addresses, tokens, secrets, or deployment-specific identifying information in this public repository.

## Current status
- Node.js and npm are available in the Arena workspace; Node.js 22 is used here. The app requires Node.js 22.12+ (the `tar` 8 dependency needs Node 22).
- `npm install` fails to build `better-sqlite3` with the default settings because node-gyp downloads Node headers from `nodejs.org`, which the sandbox cannot reach. Build it against the local headers instead: `npm_config_nodedir=/usr/local npm install` (headers exist at `/usr/local/include/node`).
- SvelteKit's Node adapter and dev server work on `0.0.0.0` for Arena preview support. `vite.config.js` allows preview hosts for compatibility.
- `npm run check`, `npm test`, and `npm run build` pass for the current app.
- `npm audit` reports no known vulnerabilities (2026-12-22, after upgrading `tar` to 8.x).
- No system browser is installed. For UI checks, install `@sparticuz/chromium` and `playwright-core` from npm into a throwaway folder under `/tmp`. Its shared libraries are inside the package: brotli-decompress `bin/al2023.tar.br`, untar it, and set `LD_LIBRARY_PATH` to the unpacked `lib` folder. Launch with plain flags (`--no-sandbox --no-zygote`).
- To test the production build with sign-in, serve a JWKS from a local HTTPS server (trust its certificate with `NODE_EXTRA_CA_CERTS`), point `CLOUDFLARE_ACCESS_ISSUER` at it, and have a small local proxy add the `Cf-Access-Jwt-Assertion` header. Playwright's `extraHTTPHeaders` are not sent for `<a download>` links.
