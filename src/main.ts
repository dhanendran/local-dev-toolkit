// https://getflywheel.github.io/local-addon-api/modules/_local_main_.html
import * as Local from '@getflywheel/local';
import * as LocalMain from '@getflywheel/local/main';
import fs from 'fs-extra';
import path from 'path';
import { promisify } from 'util';
import { execFile } from 'child_process';

const execFileAsync = promisify(execFile);

/**
 * Debug constants this add-on can toggle from the Debug tab. Each is a simple
 * on/off boolean that we write into wp-config.php via `wp config set`.
 */
const DEBUG_CONSTANTS = [
	'WP_DEBUG',
	'WP_DEBUG_LOG',
	'WP_DEBUG_DISPLAY',
	'SCRIPT_DEBUG',
	'SAVEQUERIES',
];

export default function (context: LocalMain.AddonMainContext): void {
	const { localLogger, siteData, wpCli } = LocalMain.getServiceContainer().cradle;

	const logger = localLogger.child({
		thread: 'main',
		addon: 'local-dev-toolkit',
	});

	/**
	 * Resolve a Local.Site from its id or throw a readable error.
	 */
	const getSiteOrThrow = (siteId: string): Local.Site => {
		const site = siteData.getSite(siteId);
		if (!site) {
			throw new Error(`Could not find a Local site for id "${siteId}".`);
		}
		return site;
	};

	/**
	 * Run a WP-CLI command against the site and return its stdout (trimmed).
	 * Errors are swallowed when `ignoreErrors` is set so callers can probe for
	 * optional state (e.g. whether a plugin is installed) without throwing.
	 */
	const runWp = async (
		site: Local.Site,
		wpArgs: string[],
		ignoreErrors = false,
	): Promise<string> => {
		try {
			const out = await wpCli.run(site, wpArgs, { ignoreErrors });
			return (out ?? '').toString().trim();
		} catch (err) {
			if (ignoreErrors) {
				return '';
			}
			throw err;
		}
	};

	/**
	 * Disk size (in bytes) of a directory. Uses `du` where available (fast,
	 * native) and falls back to a bounded recursive walk otherwise.
	 */
	const dirSize = async (dir: string): Promise<number> => {
		if (!(await fs.pathExists(dir))) {
			return 0;
		}

		try {
			const { stdout } = await execFileAsync('du', ['-sk', dir]);
			const kb = parseInt(stdout.trim().split(/\s+/)[0], 10);
			if (!Number.isNaN(kb)) {
				return kb * 1024;
			}
		} catch (err) {
			// `du` unavailable (e.g. Windows) — fall through to the JS walk.
		}

		let total = 0;
		const walk = async (current: string) => {
			let entries: fs.Dirent[] = [];
			try {
				entries = (await fs.readdir(current, { withFileTypes: true })) as fs.Dirent[];
			} catch (err) {
				return;
			}
			for (const entry of entries) {
				const full = path.join(current, entry.name);
				if (entry.isDirectory()) {
					await walk(full);
				} else if (entry.isFile()) {
					try {
						total += (await fs.stat(full)).size;
					} catch (err) {
						// Unreadable file — skip.
					}
				}
			}
		};
		await walk(dir);
		return total;
	};

	const logPath = (site: Local.Site): string =>
		path.join(site.paths.webRoot, 'wp-content', 'debug.log');

	/* --------------------------------------------------------------------- *
	 * Summary: WP/PHP versions, disk breakdown, log size.                   *
	 * --------------------------------------------------------------------- */
	LocalMain.addIpcAsyncListener('ldt:get-summary', async (siteId: string) => {
		const site = getSiteOrThrow(siteId);
		const webRoot = site.paths.webRoot;
		const uploadsDir = path.join(webRoot, 'wp-content', 'uploads');
		const cacheDir = path.join(webRoot, 'wp-content', 'cache');

		const [wpVersion, dbSizeRaw, uploads, cache, total] = await Promise.all([
			runWp(site, ['core', 'version'], true),
			runWp(site, ['db', 'size', '--size_format=b'], true),
			dirSize(uploadsDir),
			dirSize(cacheDir),
			dirSize(webRoot),
		]);

		const logFile = logPath(site);
		const logSize = (await fs.pathExists(logFile)) ? (await fs.stat(logFile)).size : 0;

		return {
			wpVersion: wpVersion || 'unknown',
			phpVersion: site.phpVersion || 'unknown',
			disk: {
				total,
				uploads,
				cache,
				database: parseInt(dbSizeRaw, 10) || 0,
				logs: logSize,
			},
		};
	});

	/* --------------------------------------------------------------------- *
	 * Cleanup actions.                                                      *
	 * --------------------------------------------------------------------- */
	LocalMain.addIpcAsyncListener('ldt:cleanup', async (siteId: string, action: string) => {
		const site = getSiteOrThrow(siteId);

		const idsFromList = async (listArgs: string[]): Promise<string[]> => {
			const out = await runWp(site, [...listArgs, '--format=ids'], true);
			return out ? out.split(/\s+/).filter(Boolean) : [];
		};

		try {
			switch (action) {
				case 'transients': {
					const out = await runWp(site, ['transient', 'delete', '--all']);
					return { ok: true, message: out || 'All transients deleted.' };
				}
				case 'expired-transients': {
					const out = await runWp(site, ['transient', 'delete', '--expired']);
					return { ok: true, message: out || 'Expired transients deleted.' };
				}
				case 'cache': {
					const out = await runWp(site, ['cache', 'flush']);
					return { ok: true, message: out || 'Object cache flushed.' };
				}
				case 'revisions': {
					const ids = await idsFromList(['post', 'list', '--post_type=revision']);
					if (!ids.length) {
						return { ok: true, message: 'No post revisions to delete.' };
					}
					await runWp(site, ['post', 'delete', ...ids, '--force']);
					return { ok: true, message: `Deleted ${ids.length} post revision(s).` };
				}
				case 'trash-posts': {
					const ids = await idsFromList(['post', 'list', '--post_status=trash']);
					if (!ids.length) {
						return { ok: true, message: 'Trash is already empty.' };
					}
					await runWp(site, ['post', 'delete', ...ids, '--force']);
					return { ok: true, message: `Permanently deleted ${ids.length} trashed post(s).` };
				}
				case 'spam-comments': {
					const ids = await idsFromList(['comment', 'list', '--status=spam']);
					if (!ids.length) {
						return { ok: true, message: 'No spam comments to delete.' };
					}
					await runWp(site, ['comment', 'delete', ...ids, '--force']);
					return { ok: true, message: `Deleted ${ids.length} spam comment(s).` };
				}
				case 'optimize-db': {
					await runWp(site, ['db', 'optimize']);
					return { ok: true, message: 'Database optimized.' };
				}
				default:
					return { ok: false, message: `Unknown cleanup action: ${action}` };
			}
		} catch (err) {
			logger.log('warn', `Cleanup "${action}" failed for ${siteId}: ${err.message}`);
			return {
				ok: false,
				message: `Action failed: ${err.message}. Is the site running?`,
			};
		}
	});

	/* --------------------------------------------------------------------- *
	 * Debug constants (read + toggle via wp-config.php).                    *
	 * --------------------------------------------------------------------- */
	const readDebugState = async (site: Local.Site) => {
		const state: { [key: string]: boolean } = {};
		const raw = await runWp(
			site,
			['config', 'list', '--fields=name,value', '--format=json'],
			true,
		);

		let parsed: Array<{ name: string; value: string }> = [];
		try {
			parsed = raw ? JSON.parse(raw) : [];
		} catch (err) {
			parsed = [];
		}

		const byName: { [key: string]: string } = {};
		for (const row of parsed) {
			byName[row.name] = String(row.value);
		}

		for (const name of DEBUG_CONSTANTS) {
			const val = byName[name];
			state[name] = val === '1' || val === 'true';
		}
		return state;
	};

	LocalMain.addIpcAsyncListener('ldt:get-debug', async (siteId: string) => {
		const site = getSiteOrThrow(siteId);
		const qmRaw = await runWp(
			site,
			['plugin', 'get', 'query-monitor', '--field=status'],
			true,
		);
		return {
			constants: await readDebugState(site),
			queryMonitor: qmRaw || 'not-installed',
		};
	});

	LocalMain.addIpcAsyncListener(
		'ldt:set-debug',
		async (siteId: string, name: string, value: boolean) => {
			const site = getSiteOrThrow(siteId);
			if (!DEBUG_CONSTANTS.includes(name)) {
				throw new Error(`Refusing to set unrecognised constant "${name}".`);
			}
			try {
				await runWp(site, [
					'config',
					'set',
					name,
					value ? 'true' : 'false',
					'--raw',
					'--type=constant',
				]);
				return { ok: true, constants: await readDebugState(site) };
			} catch (err) {
				logger.log('warn', `Failed to set ${name} for ${siteId}: ${err.message}`);
				return { ok: false, message: err.message, constants: await readDebugState(site) };
			}
		},
	);

	LocalMain.addIpcAsyncListener('ldt:install-qm', async (siteId: string) => {
		const site = getSiteOrThrow(siteId);
		try {
			await runWp(site, ['plugin', 'install', 'query-monitor', '--activate']);
			return { ok: true, message: 'Query Monitor installed and activated.' };
		} catch (err) {
			return { ok: false, message: `Install failed: ${err.message}. Is the site running?` };
		}
	});

	/* --------------------------------------------------------------------- *
	 * debug.log viewer.                                                     *
	 * --------------------------------------------------------------------- */
	LocalMain.addIpcAsyncListener('ldt:read-log', async (siteId: string) => {
		const site = getSiteOrThrow(siteId);
		const file = logPath(site);

		if (!(await fs.pathExists(file))) {
			return { exists: false, size: 0, content: '', truncated: false };
		}

		const { size } = await fs.stat(file);
		const maxBytes = 128 * 1024; // show the last 128 KB
		const start = size > maxBytes ? size - maxBytes : 0;

		const fd = await fs.open(file, 'r');
		try {
			const length = size - start;
			const buffer = Buffer.alloc(length);
			await fs.read(fd, buffer, 0, length, start);
			return {
				exists: true,
				size,
				content: buffer.toString('utf8'),
				truncated: start > 0,
			};
		} finally {
			await fs.close(fd);
		}
	});

	LocalMain.addIpcAsyncListener('ldt:clear-log', async (siteId: string) => {
		const site = getSiteOrThrow(siteId);
		const file = logPath(site);
		if (await fs.pathExists(file)) {
			await fs.truncate(file, 0);
		}
		return { ok: true };
	});
}
