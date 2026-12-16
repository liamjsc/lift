import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { hasBearer } from '$lib/server/token';
import { APP, lease } from '$lib/server/work';
import type { RequestHandler } from './$types';

/** The runner on Liam's PC pulls Claude work here with `Authorization: Bearer $WORK_TOKEN`. Anyone else gets a 404. */
export const GET: RequestHandler = async ({ request, url }) => {
	if (!hasBearer(request, env.WORK_TOKEN)) return json({ message: 'Not found.' }, { status: 404 });
	const asked = Number(url.searchParams.get('limit') ?? 1);
	const limit = Number.isInteger(asked) ? Math.min(Math.max(asked, 1), 20) : 1;
	return json({ app: APP, items: await lease(limit) });
};
