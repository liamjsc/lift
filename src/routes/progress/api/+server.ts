import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { starExercise, unstarExercise } from '$lib/server/progress';

/**
 * POST /progress/api — star/unstar dispatcher, mirroring /workout/api's shape.
 * Body: { action: 'star' | 'unstar', exerciseId }.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'not authenticated');
	const userId = locals.user.id;
	let body: { action?: string; exerciseId?: string };
	try {
		body = await request.json();
	} catch {
		throw error(400, 'invalid JSON body');
	}
	const exerciseId = String(body.exerciseId ?? '');
	if (!exerciseId) throw error(400, 'exerciseId is required');

	try {
		switch (body.action) {
			case 'star':
				await starExercise(userId, exerciseId);
				return json({ ok: true, starred: true });
			case 'unstar':
				await unstarExercise(userId, exerciseId);
				return json({ ok: true, starred: false });
			default:
				throw error(400, `unknown action: ${body.action}`);
		}
	} catch (e) {
		if (e instanceof Error && e.message === 'exercise not found') throw error(404, e.message);
		throw e;
	}
};
