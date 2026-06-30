import { sql } from 'drizzle-orm';
import { db } from '$lib/server/db';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	if (!db) return { db: 'not configured (set DATABASE_URL)' };
	try {
		await db.execute(sql`select 1`);
		return { db: 'connected ✓' };
	} catch {
		return { db: 'unreachable ✗' };
	}
};
