import { createMcpHandler, withMcpAuth } from 'mcp-handler';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { auth } from '$lib/server/auth';
import { searchExercises } from '$lib/server/workout';

/**
 * MCP server (M0, 2026-07-01). Streamable-HTTP MCP endpoint at `/mcp` so any Claude client can
 * drive lift as tools. Each tool is a thin proxy to the same `$lib/server/*` functions the REST
 * API uses — no business logic is reimplemented here.
 *
 * Auth: `withMcpAuth` challenges unauthenticated calls (401 → resource-metadata pointer so the
 * client discovers our OAuth server and does DCR + auth-code/PKCE), then validates the bearer via
 * Better Auth's `getMcpSession`. The resolved `user.id` is threaded to tools through `authInfo`.
 *
 * M0 ships one tool (`search_exercises`) to prove the connector path end-to-end; M1 adds the full
 * catalog (set_upcoming_workout, regimens/templates, progress, sessions, feed…).
 */

const mcpHandler = createMcpHandler(
	(server) => {
		server.tool(
			'search_exercises',
			'Search the lift exercise catalog to resolve or disambiguate an exercise name before ' +
				'writing a workout. Returns matching canonical exercise names.',
			{ query: z.string().describe('Partial or full exercise name, e.g. "incline press"') },
			async ({ query }, extra) => {
				const userId = (extra?.authInfo?.extra as { userId?: string } | undefined)?.userId;
				if (!userId) throw new Error('unauthenticated');
				const results = await searchExercises(query ?? '');
				return { content: [{ type: 'text', text: JSON.stringify({ results }) }] };
			}
		);
	},
	{ serverInfo: { name: 'lift', version: '0.1.0' } },
	{ basePath: '', disableSse: true }
);

const authedHandler = withMcpAuth(
	mcpHandler,
	async (req, bearerToken) => {
		if (!bearerToken) return undefined;
		const session = await auth.api.getMcpSession({ headers: req.headers });
		if (!session) return undefined;
		return {
			token: bearerToken,
			clientId: session.clientId ?? 'unknown',
			scopes: (session.scopes ?? '').split(' ').filter(Boolean),
			extra: { userId: session.userId }
		};
	},
	{ required: true, resourceMetadataPath: '/.well-known/oauth-protected-resource' }
);

export const POST: RequestHandler = ({ request }) => authedHandler(request);
export const GET: RequestHandler = ({ request }) => authedHandler(request);
export const DELETE: RequestHandler = ({ request }) => authedHandler(request);
