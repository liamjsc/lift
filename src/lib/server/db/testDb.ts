import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import quickLogSql from '../../../../drizzle/0015_quick_log.sql?raw';
import * as tables from './schema';

/**
 * An in-memory Postgres with lift's schema, for tests that run real SQL. Use it in place of
 * `./db` with `vi.mock('./db', () => import('./db/testDb'))`, then await `migrateTestDb()`.
 */
const client = new PGlite();
// Re-exporting the namespace import (`export { schema }`) reads as undefined under vitest.
export const schema = tables;
export const db = drizzle(client, { schema });

/** The journaled migrations, then 0015, which isn't journaled. 0013 already covers the unjournaled 0011 and 0012. */
export async function migrateTestDb() {
	await migrate(db, { migrationsFolder: 'drizzle' });
	await client.exec(quickLogSql);
}
