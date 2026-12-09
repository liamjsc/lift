#!/usr/bin/env node
/**
 * lift-mcp (M3) — local stdio MCP server for Claude Code / agentic clients.
 *
 * A THIN BRIDGE, not a second tool catalog: this process is a stdio MCP *server* to the local
 * client and an MCP *client* of the hosted `/mcp` (streamable HTTP). It forwards `tools/list`
 * and `tools/call` verbatim, injecting the device-flow bearer — so the 23 tool schemas and the
 * server `instructions` live only in the deployed route and are reflected here live (a tool
 * added server-side appears in Claude Code with no client release).
 *
 *   { "mcpServers": { "lift": { "command": "npx", "args": ["-y", "lift-mcp"] } } }
 *   (unpublished: { "command": "node", "args": ["/path/to/lift/mcp-stdio.mjs"] })
 *
 * Auth: the same RFC 8628 device grant as scripts/lift-agent.mjs, sharing its token cache at
 * ~/.config/lift/credentials — pairing once covers both. First run with no/expired token prints
 * the approve link + bare code to STDERR (stdout is the MCP wire) and polls until approved.
 * `node mcp-stdio.mjs link` re-pairs explicitly. Base URL: $LIFT_URL (default lift.weathertop.dev).
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chmodSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
	ListToolsRequestSchema,
	ListToolsResultSchema,
	CallToolRequestSchema,
	CallToolResultSchema
} from '@modelcontextprotocol/sdk/types.js';

const BASE = (process.env.LIFT_URL ?? 'https://lift.weathertop.dev').replace(/\/$/, '');
const CLIENT_ID = 'lift-cli'; // same client as lift-agent.mjs — one pairing covers both
const CRED_DIR = join(homedir(), '.config', 'lift');
const CRED_FILE = join(CRED_DIR, 'credentials');
const GRANT = 'urn:ietf:params:oauth:grant-type:device_code';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const err = (...a) => console.error(...a); // stdout is the MCP channel — humans get stderr

// ---- token cache (shared with scripts/lift-agent.mjs — same file, same shape) ----------------
function saveToken(token) {
	mkdirSync(CRED_DIR, { recursive: true });
	writeFileSync(CRED_FILE, JSON.stringify({ token, base: BASE }, null, 2), { mode: 0o600 });
	// The write's mode only applies to a new file; this tightens one an older version left 0644.
	chmodSync(CRED_FILE, 0o600);
}
function loadToken() {
	if (!existsSync(CRED_FILE)) return null;
	try {
		return JSON.parse(readFileSync(CRED_FILE, 'utf8')).token ?? null;
	} catch {
		return null;
	}
}
function openBrowser(url) {
	const cmd =
		process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
	execFile(cmd, [url], () => {});
}

// ---- device flow (RFC 8628, same endpoints as lift-agent.mjs) --------------------------------
async function deviceFlow() {
	const codeRes = await fetch(`${BASE}/api/auth/device/code`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ client_id: CLIENT_ID })
	});
	if (!codeRes.ok) throw new Error(`Failed to start device pairing: ${await codeRes.text()}`);
	const d = await codeRes.json();
	const complete = d.verification_uri_complete ?? d.verification_uri;
	// Show the one-click link AND the bare URL + code separately — terminals truncate long
	// clickable links mid-code (the repeated "Invalid user code" lesson).
	err('\n  ── Pair lift ───────────────────────────────────────────');
	err('  Open this link and click Approve (you may need to sign in):');
	err(`\n    ${complete}\n`);
	err('  Or go to this page and enter the code manually:');
	err(`\n    ${d.verification_uri ?? `${BASE}/device`}`);
	err(`    code: ${d.user_code}\n`);
	err('  ────────────────────────────────────────────────────────');
	err('  Waiting for approval…');
	openBrowser(complete); // best-effort; headless boxes use the link above

	let interval = (d.interval ?? 5) * 1000;
	const deadline = Date.now() + (d.expires_in ?? 900) * 1000;
	while (Date.now() < deadline) {
		await sleep(interval);
		const tokRes = await fetch(`${BASE}/api/auth/device/token`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ grant_type: GRANT, device_code: d.device_code, client_id: CLIENT_ID })
		});
		const body = await tokRes.json().catch(() => ({}));
		if (tokRes.ok && body.access_token) {
			saveToken(body.access_token);
			err(`\n  ✓ Paired. Token saved to ${CRED_FILE}\n`);
			return body.access_token;
		}
		if (body.error === 'authorization_pending') continue;
		if (body.error === 'slow_down') {
			interval += 5000;
			continue;
		}
		if (body.error === 'access_denied') throw new Error('Pairing denied in the browser.');
		if (body.error === 'expired_token') break;
	}
	throw new Error('Pairing timed out. Run again (or: node mcp-stdio.mjs link).');
}

// ---- hosted /mcp connection ------------------------------------------------------------------
async function connectHosted(token) {
	const client = new Client({ name: 'lift-mcp', version: '0.1.0' });
	const transport = new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
		requestInit: { headers: { authorization: `Bearer ${token}` } }
	});
	await client.connect(transport);
	return client;
}
const looksUnauthorized = (e) => /\b401\b|invalid_token|unauthorized/i.test(String(e?.message ?? e));

// ---- main: bridge stdio ⇄ hosted -------------------------------------------------------------
async function serve() {
	let token = loadToken() ?? (await deviceFlow());
	let hosted;
	try {
		hosted = await connectHosted(token);
	} catch (e) {
		if (!looksUnauthorized(e)) throw e;
		err('  Cached token rejected — pairing again.');
		token = await deviceFlow();
		hosted = await connectHosted(token);
	}

	// Mirror the hosted server's identity + instructions so the local client sees the real thing.
	const info = hosted.getServerVersion() ?? { name: 'lift', version: '0.0.0' };
	const local = new Server(
		{ name: info.name, version: info.version },
		{ capabilities: { tools: {} }, instructions: hosted.getInstructions() }
	);

	local.setRequestHandler(ListToolsRequestSchema, (req) =>
		hosted.request({ method: 'tools/list', params: req.params }, ListToolsResultSchema)
	);
	local.setRequestHandler(CallToolRequestSchema, async (req) => {
		try {
			return await hosted.request({ method: 'tools/call', params: req.params }, CallToolResultSchema);
		} catch (e) {
			if (looksUnauthorized(e))
				return {
					content: [
						{
							type: 'text',
							text: `lift token expired or was revoked. Re-pair by running: node ${process.argv[1]} link — then retry.`
						}
					],
					isError: true
				};
			throw e;
		}
	});

	local.onclose = () => process.exit(0); // client hung up (stdin closed)
	await local.connect(new StdioServerTransport());
	err(`  lift-mcp bridging stdio ⇄ ${BASE}/mcp`);
}

// ---- entry -----------------------------------------------------------------------------------
const HELP = `lift-mcp — local stdio MCP server for lift (bridges to ${BASE}/mcp).

USAGE
  node mcp-stdio.mjs          Serve MCP over stdio (what an .mcp.json entry runs).
                              First run pairs via the device flow (approve in browser).
  node mcp-stdio.mjs link     (Re-)pair explicitly and exit. Token: ${CRED_FILE}
  node mcp-stdio.mjs help     Show this.

CONFIG
  LIFT_URL   Base URL override (default https://lift.weathertop.dev).`;

const cmd = process.argv[2];
if (cmd === 'link') {
	deviceFlow().then(
		() => process.exit(0),
		(e) => {
			err(`\n  ✗ ${e.message}\n`);
			process.exit(1);
		}
	);
} else if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
	console.log(HELP);
} else if (cmd) {
	console.log(HELP);
	process.exit(1);
} else {
	serve().catch((e) => {
		err(`lift-mcp failed to start: ${e?.message ?? e}`);
		process.exit(1);
	});
}
