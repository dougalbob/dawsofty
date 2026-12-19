# Arena Sandbox Notes

Record only general Arena development-environment issues and resolutions here. Do not put private Unraid paths, real email addresses, tokens, secrets, or deployment-specific identifying information in this public repository.

## Current status
- Node.js and npm are available in the Arena workspace; `npm install` completed successfully.
- Vite dev server works on `0.0.0.0` and can be exposed as an Arena preview. Set Vite `server.host` to `0.0.0.0`; `allowedHosts: true` is currently used for preview-host compatibility.
- `npm run build` succeeds for the current Vite + Svelte prototype.
- No other Arena environment issues have been encountered or resolved.
- Agreed target stack remains SvelteKit/TypeScript, SQLite, and a single Docker container. The current SPA is only a prototype.
