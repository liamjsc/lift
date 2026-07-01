import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { reorderTemplates } from '$lib/server/templates';

/**
 * POST /api/regimens/:id/reorder — set the order of the regimen's templates.
 * Body: `{ templateIds: [id, id, …] }` in the desired sequence. Session/bearer-authed.
 */
export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw error(400, 'invalid JSON body');
	}
	const ids = (body as Record<string, unknown>)?.templateIds;
	if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string')) {
		return json(
			{ error: 'invalid_reorder', problems: ['"templateIds" must be an array of template ids'] },
			{ status: 400 }
		);
	}
	const ok = await reorderTemplates(locals.user.id, params.id, ids as string[]);
	if (!ok) throw error(404, 'regimen not found');
	return json({ ok: true });
};
