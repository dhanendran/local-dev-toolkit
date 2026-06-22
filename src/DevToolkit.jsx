import React, { Component } from 'react';

// https://getflywheel.github.io/local-addon-api/modules/_local_renderer_.html
import * as LocalRenderer from '@getflywheel/local/renderer';

// https://github.com/getflywheel/local-components
import { Button, PrimaryButton, Title, Text } from '@getflywheel/local-components';

const TABS = [
	{ id: 'cleanup', label: 'Cleanup' },
	{ id: 'debug', label: 'Debug & Logs' },
];

const CLEANUP_ACTIONS = [
	{ id: 'transients', label: 'Clear all transients', hint: 'Delete the transient option cache.' },
	{ id: 'expired-transients', label: 'Clear expired transients', hint: 'Only remove stale transients.' },
	{ id: 'cache', label: 'Flush object cache', hint: 'wp cache flush.' },
	{ id: 'revisions', label: 'Delete post revisions', hint: 'Remove all stored revisions.' },
	{ id: 'trash-posts', label: 'Empty post trash', hint: 'Permanently delete trashed posts.' },
	{ id: 'spam-comments', label: 'Delete spam comments', hint: 'Remove comments marked spam.' },
	{ id: 'optimize-db', label: 'Optimize database', hint: 'Run OPTIMIZE on all tables.' },
];

const DEBUG_CONSTANTS = [
	{ name: 'WP_DEBUG', label: 'WP_DEBUG', hint: 'Master debug switch.' },
	{ name: 'WP_DEBUG_LOG', label: 'WP_DEBUG_LOG', hint: 'Write notices to wp-content/debug.log.' },
	{ name: 'WP_DEBUG_DISPLAY', label: 'WP_DEBUG_DISPLAY', hint: 'Print errors into the page.' },
	{ name: 'SCRIPT_DEBUG', label: 'SCRIPT_DEBUG', hint: 'Load unminified core CSS/JS.' },
	{ name: 'SAVEQUERIES', label: 'SAVEQUERIES', hint: 'Record DB queries for profiling.' },
];

function formatBytes (bytes) {
	if (!bytes) {
		return '0 B';
	}
	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	const i = Math.floor(Math.log(bytes) / Math.log(1024));
	return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export default class DevToolkit extends Component {
	constructor (props) {
		super(props);

		this.state = {
			siteId: props.site?.id,
			activeTab: 'cleanup',

			summary: null,
			loadingSummary: false,

			busyAction: null,
			cleanupResults: {},

			debug: null,
			busyConstant: null,
			qmBusy: false,

			log: null,
			logBusy: false,
		};

		this.loadSummary = this.loadSummary.bind(this);
		this.loadDebug = this.loadDebug.bind(this);
		this.loadLog = this.loadLog.bind(this);
		this.runCleanup = this.runCleanup.bind(this);
		this.toggleConstant = this.toggleConstant.bind(this);
		this.installQueryMonitor = this.installQueryMonitor.bind(this);
		this.clearLog = this.clearLog.bind(this);
	}

	componentDidMount () {
		this.loadSummary();
		this.loadDebug();
		this.loadLog();
	}

	async loadSummary () {
		this.setState({ loadingSummary: true });
		try {
			const summary = await LocalRenderer.ipcAsync('ldt:get-summary', this.state.siteId);
			this.setState({ summary, loadingSummary: false });
		} catch (err) {
			this.setState({ loadingSummary: false });
		}
	}

	async loadDebug () {
		try {
			const debug = await LocalRenderer.ipcAsync('ldt:get-debug', this.state.siteId);
			this.setState({ debug });
		} catch (err) {
			// Leave the previous state in place.
		}
	}

	async loadLog () {
		this.setState({ logBusy: true });
		try {
			const log = await LocalRenderer.ipcAsync('ldt:read-log', this.state.siteId);
			this.setState({ log, logBusy: false });
		} catch (err) {
			this.setState({ logBusy: false });
		}
	}

	async runCleanup (action) {
		this.setState({ busyAction: action });
		try {
			const result = await LocalRenderer.ipcAsync('ldt:cleanup', this.state.siteId, action);
			this.setState((prev) => ({
				busyAction: null,
				cleanupResults: { ...prev.cleanupResults, [action]: result },
			}));
			this.loadSummary();
		} catch (err) {
			this.setState((prev) => ({
				busyAction: null,
				cleanupResults: {
					...prev.cleanupResults,
					[action]: { ok: false, message: err.message },
				},
			}));
		}
	}

	async toggleConstant (name, nextValue) {
		this.setState({ busyConstant: name });
		try {
			const result = await LocalRenderer.ipcAsync('ldt:set-debug', this.state.siteId, name, nextValue);
			this.setState((prev) => ({
				busyConstant: null,
				debug: { ...prev.debug, constants: result.constants },
			}));
			// Toggling WP_DEBUG_LOG can create/remove the log file.
			this.loadLog();
		} catch (err) {
			this.setState({ busyConstant: null });
		}
	}

	async installQueryMonitor () {
		this.setState({ qmBusy: true });
		try {
			await LocalRenderer.ipcAsync('ldt:install-qm', this.state.siteId);
		} finally {
			this.setState({ qmBusy: false });
			this.loadDebug();
		}
	}

	async clearLog () {
		this.setState({ logBusy: true });
		try {
			await LocalRenderer.ipcAsync('ldt:clear-log', this.state.siteId);
		} finally {
			this.loadLog();
		}
	}

	renderTabBar () {
		return (
			<div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid #e8e8e8', marginBottom: '20px' }}>
				{TABS.map((tab) => {
					const active = this.state.activeTab === tab.id;
					return (
						<button
							key={tab.id}
							onClick={() => this.setState({ activeTab: tab.id })}
							style={{
								background: 'none',
								border: 'none',
								borderBottom: active ? '2px solid #51bb7b' : '2px solid transparent',
								color: active ? '#1f2d3d' : '#7a7a7a',
								fontWeight: active ? 600 : 400,
								fontSize: '14px',
								padding: '8px 14px',
								cursor: 'pointer',
							}}
						>
							{tab.label}
						</button>
					);
				})}
			</div>
		);
	}

	renderHeader () {
		const { summary, loadingSummary } = this.state;
		return (
			<div style={{ marginBottom: '16px' }}>
				<Title size="m">{this.props.site?.name || 'Dev Toolkit'}</Title>
				<Text style={{ color: '#7a7a7a', fontSize: '13px' }}>
					{loadingSummary && !summary
						? 'Reading site info…'
						: summary
							? `WordPress ${summary.wpVersion} · PHP ${summary.phpVersion}`
							: 'Site info unavailable — start the site to load details.'}
				</Text>
			</div>
		);
	}

	renderDiskCard () {
		const { summary } = this.state;
		const disk = summary?.disk;
		const rows = [
			['Total site', disk?.total],
			['Uploads', disk?.uploads],
			['Database', disk?.database],
			['Cache', disk?.cache],
			['debug.log', disk?.logs],
		];
		return (
			<div style={{ background: '#f7f8fa', borderRadius: '8px', padding: '16px', marginBottom: '20px' }}>
				<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
					<strong style={{ fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.04em', color: '#7a7a7a' }}>
						Disk usage
					</strong>
					<Button onClick={this.loadSummary}>Refresh</Button>
				</div>
				<div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '10px' }}>
					{rows.map(([label, value]) => (
						<div key={label}>
							<div style={{ fontSize: '18px', fontWeight: 600, color: '#1f2d3d' }}>
								{disk ? formatBytes(value) : '—'}
							</div>
							<div style={{ fontSize: '12px', color: '#7a7a7a' }}>{label}</div>
						</div>
					))}
				</div>
			</div>
		);
	}

	renderCleanupTab () {
		const { busyAction, cleanupResults } = this.state;
		return (
			<div>
				{this.renderDiskCard()}
				<div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
					{CLEANUP_ACTIONS.map((action) => {
						const result = cleanupResults[action.id];
						const busy = busyAction === action.id;
						return (
							<div
								key={action.id}
								style={{
									display: 'flex',
									alignItems: 'center',
									justifyContent: 'space-between',
									border: '1px solid #ececec',
									borderRadius: '8px',
									padding: '12px 14px',
								}}
							>
								<div style={{ marginRight: '12px' }}>
									<div style={{ fontWeight: 600, color: '#1f2d3d' }}>{action.label}</div>
									<div style={{ fontSize: '12px', color: '#7a7a7a' }}>{action.hint}</div>
									{result && (
										<div style={{ fontSize: '12px', marginTop: '4px', color: result.ok ? '#2e8b57' : '#c0392b' }}>
											{result.message}
										</div>
									)}
								</div>
								<Button disabled={!!busyAction} onClick={() => this.runCleanup(action.id)}>
									{busy ? 'Running…' : 'Run'}
								</Button>
							</div>
						);
					})}
				</div>
			</div>
		);
	}

	renderDebugTab () {
		const { debug, busyConstant, qmBusy, log, logBusy } = this.state;
		const constants = debug?.constants || {};
		const qm = debug?.queryMonitor;

		return (
			<div>
				<div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '20px' }}>
					{DEBUG_CONSTANTS.map((c) => {
						const on = !!constants[c.name];
						const busy = busyConstant === c.name;
						return (
							<div
								key={c.name}
								style={{
									display: 'flex',
									alignItems: 'center',
									justifyContent: 'space-between',
									border: '1px solid #ececec',
									borderRadius: '8px',
									padding: '12px 14px',
								}}
							>
								<div>
									<div style={{ fontWeight: 600, color: '#1f2d3d', fontFamily: 'monospace' }}>{c.label}</div>
									<div style={{ fontSize: '12px', color: '#7a7a7a' }}>{c.hint}</div>
								</div>
								<div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
									<span style={{ fontSize: '12px', fontWeight: 600, color: on ? '#2e8b57' : '#7a7a7a' }}>
										{on ? 'On' : 'Off'}
									</span>
									<Button disabled={!!busyConstant || !debug} onClick={() => this.toggleConstant(c.name, !on)}>
										{busy ? '…' : on ? 'Disable' : 'Enable'}
									</Button>
								</div>
							</div>
						);
					})}
				</div>

				<div style={{ background: '#f7f8fa', borderRadius: '8px', padding: '14px', marginBottom: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
					<div>
						<div style={{ fontWeight: 600, color: '#1f2d3d' }}>Query Monitor</div>
						<div style={{ fontSize: '12px', color: '#7a7a7a' }}>
							{qm === 'active'
								? 'Installed and active.'
								: qm === 'inactive'
									? 'Installed but inactive.'
									: 'Not installed.'}
						</div>
					</div>
					{qm !== 'active' && (
						<PrimaryButton disabled={qmBusy || !debug} onClick={this.installQueryMonitor}>
							{qmBusy ? 'Installing…' : qm === 'inactive' ? 'Activate' : 'Install'}
						</PrimaryButton>
					)}
				</div>

				<div>
					<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
						<strong style={{ fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.04em', color: '#7a7a7a' }}>
							debug.log {log?.exists ? `(${formatBytes(log.size)})` : ''}
						</strong>
						<div style={{ display: 'flex', gap: '8px' }}>
							<Button onClick={this.loadLog}>Refresh</Button>
							<Button disabled={!log?.exists} onClick={this.clearLog}>Clear</Button>
						</div>
					</div>
					<pre
						style={{
							background: '#1f2d3d',
							color: '#e6edf3',
							borderRadius: '8px',
							padding: '12px',
							fontSize: '12px',
							lineHeight: 1.5,
							maxHeight: '320px',
							overflow: 'auto',
							margin: 0,
							whiteSpace: 'pre-wrap',
							wordBreak: 'break-word',
						}}
					>
						{logBusy
							? 'Reading log…'
							: !log || !log.exists
								? 'No debug.log found. Enable WP_DEBUG_LOG above and reproduce the issue to generate one.'
								: (log.truncated ? '… (showing the last 128 KB) …\n\n' : '') + (log.content || '(empty)')}
					</pre>
				</div>
			</div>
		);
	}

	render () {
		return (
			<div style={{ flex: '1', overflowY: 'auto', padding: '20px' }}>
				{this.renderHeader()}
				{this.renderTabBar()}
				{this.state.activeTab === 'cleanup' ? this.renderCleanupTab() : this.renderDebugTab()}
			</div>
		);
	}
}
