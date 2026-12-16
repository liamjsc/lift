import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { hasBearer } from '$lib/server/token';
import { release } from '$lib/server/work';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, params }) => {
	const id = Number(params.id);
	if (!hasBearer(request, env.WORK_TOKEN) || !Number.isInteger(id)) return json({ message: 'Not found.' }, { status: 404 });
	const reply = await release(id, await request.json().catch(() => null));
	return json(reply.body, { status: reply.status });
};
