# Windows Client Startup & Auto-Update Scripts

These scripts automate startup and updates on the client's Windows PC:

- `startup.ps1` — Waits for network, runs `git fetch` against `origin/main`, pulls + runs `pnpm install --frozen-lockfile && pnpm build` when new commits arrive, starts `apps/server` hidden in the background, waits for `/health`, and opens the configured browser (`STARTUP_BROWSER=auto|edge|chrome` in `.env`, auto-detecting Chrome or Microsoft Edge).
- `start-hidden.vbs` — Runs `startup.ps1` with no visible PowerShell/CMD window.
- `install-startup-task.ps1` — Registers the Windows Task Scheduler `AtLogOn` task (`BluechipAutomationsStartup`).
- `uninstall-startup-task.ps1` — Removes the Task Scheduler task and stops the background server.

Logs are written to `data/startup.log`, `data/server.log`, and `data/server.err.log`.

## Releasing Updates
When pushing an update to `main` that changes `apps/linkedin-extension`, bump `"version"` in `apps/linkedin-extension/public/manifest.json` (e.g. `0.1.0` -> `0.1.1`). If Chrome or Microsoft Edge happens to stay open during an update, the extension checks `/health`'s `extensionVersion` and calls `chrome.runtime.reload()` automatically.
