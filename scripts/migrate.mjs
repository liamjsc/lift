// Applies the SQL migrations in ./drizzle to the database in DATABASE_URL.
// Run with: npm run db:migrate  (loads .env via --env-file)
import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { migrate } from 'drizzle-orm/neon-http/migrator';

const url = process.env.DATABASE_URL;
if (!url) {
	console.error('DATABASE_URL is not set');
	process.exit(1);
}

const db = drizzle(neon(url));
await migrate(db, { migrationsFolder: './drizzle' });
console.log('migrations applied ✓');
