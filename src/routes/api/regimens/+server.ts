import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { listRegimens, createRegimen } from '$lib/server/templates';

/**
 * GET  /api/regimens — the user's regimens (active flagged) with nested templates + targets.
 * POST /api/regimens — create a regimen `{ name, notes?, activate? }` (activate default true →
 *   becomes the single active regimen). Session/bearer-authed; agent-managed.
 */
export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	return json({ regimens: await listRegimens(locals.user.id) });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw error(400, 'invalid JSON body');
	}
	const b = (body ?? {}) as Record<string, unknown>;
	if (typeof b.name !== 'string' || !b.name.trim()) {
		return json({ error: 'invalid_regimen', problems: ['"name" is required'] }, { status: 400 });
	}
	const { id } = await createRegimen(locals.user.id, {
		name: b.name.trim(),
		notes: typeof b.notes === 'string' ? b.notes : null,
		activate: b.activate !== false
	});
	return json({ id }, { status: 201 });
};
