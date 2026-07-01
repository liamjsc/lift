import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { updateRegimen, deleteRegimen } from '$lib/server/templates';

/**
 * PATCH  /api/regimens/:id — rename / set notes / `{ isActive: true }` to make it the active one.
 * DELETE /api/regimens/:id — remove it (and its templates).
 */
export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw error(400, 'invalid JSON body');
	}
	const b = (body ?? {}) as Record<string, unknown>;
	const ok = await updateRegimen(locals.user.id, params.id, {
		name: typeof b.name === 'string' ? b.name : undefined,
		notes: typeof b.notes === 'string' ? b.notes : undefined,
		isActive: typeof b.isActive === 'boolean' ? b.isActive : undefined
	});
	if (!ok) throw error(404, 'regimen not found');
	return json({ ok: true });
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const ok = await deleteRegimen(locals.user.id, params.id);
	if (!ok) throw error(404, 'regimen not found');
	return json({ ok: true });
};
