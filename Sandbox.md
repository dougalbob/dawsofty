# Arena Sandbox Notes

Record only general Arena development-environment issues and resolutions here. Do not put private Unraid paths, real email addresses, tokens, secrets, or deployment-specific identifying information in this public repository.

## Current status
- Node.js and npm are available in the Arena workspace; Node.js 22 is used here. The current Vite 8 toolchain requires Node.js 20.19+ or 22.12+.
- SvelteKit's Node adapter and dev server work on `0.0.0.0` for Arena preview support. `vite.config.js` allows preview hosts for compatibility.
- `npm run check`, `npm test`, and `npm run build` pass for the current app.
- `npm audit` reports no known vulnerabilities.
- No other Arena environment issues have been encountered or resolved.
