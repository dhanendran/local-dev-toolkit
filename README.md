# Local Dev Toolkit

![Local Dev Toolkit — disk cleanup and debug tools, built right into Local](.github/featured.png)

A [Local](https://localwp.com/) (LocalWP) add-on with disk cleanup and debug tools for the site you're working on — clear transients/caches/revisions, see a disk-usage breakdown, toggle `WP_DEBUG`, install Query Monitor, and tail `debug.log`, all per site.

Everything runs against the currently selected Local site via WP-CLI, so there's nothing to configure.

## Features

Adds a **Dev Toolkit** item to a site's **Tools** menu with two tabs.

### Cleanup

- **Disk usage breakdown** — total site, uploads, database, cache, and `debug.log` sizes, with a refresh button.
- **One-click tidy actions**, each reporting what it did:
  - Clear all transients
  - Clear expired transients
  - Flush the object cache
  - Delete post revisions
  - Empty the post trash
  - Delete spam comments
  - Optimize the database

### Debug & Logs

- **Toggle debug constants** — `WP_DEBUG`, `WP_DEBUG_LOG`, `WP_DEBUG_DISPLAY`, `SCRIPT_DEBUG`, and `SAVEQUERIES`. Changes are written safely into `wp-config.php` via `wp config set` (no manual editing).
- **Query Monitor** — see whether it's installed/active and install or activate it in one click.
- **`debug.log` viewer** — tails the last 128 KB of the log, with refresh and clear.

> The site must be **running** for actions that hit the database (cleanup actions, DB size, Query Monitor install). Disk sizes, debug-constant toggles, and the log viewer work whether the site is running or stopped.

## Installation

### From a release

Clone (or copy) this add-on into Local's add-ons directory for your platform:

- macOS: `~/Library/Application Support/Local/addons`
- Windows: `C:\Users\<username>\AppData\Roaming\Local\addons`
- Linux: `~/.config/Local/addons`

Then install dependencies and build:

```bash
yarn install
yarn build
```

Restart Local and enable the add-on if prompted.

### For development

```bash
git clone git@github.com:dhanendran/local-dev-toolkit.git
cd local-dev-toolkit
yarn install
yarn build        # or: yarn watch
```

Symlink (or clone) the folder into the add-ons directory above so Local can load it, then restart Local.

## How it works

- `src/renderer.jsx` registers the **Dev Toolkit** item on the per-site Tools menu and renders the React panel (`src/DevToolkit.jsx`).
- `src/main.ts` runs in Local's main process and exposes IPC handlers (`ldt:*`) that call `cradle.wpCli.run(site, …)` for WP-CLI work and read the site's files for disk usage and the log.
- All of `/src` is transpiled to `/lib` by TypeScript. Anything in `/lib` is generated and git-ignored.

## License

MIT

---

Built by [Dhanendran Rajagopal](https://dhanendranrajagopal.me) · [D9 Labs](https://d9labs.io)