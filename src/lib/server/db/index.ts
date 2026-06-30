import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { env } from '$env/dynamic/private';
import * as schema from './schema';

// Single shared db client. DATABASE_URL is provisioned in Neon and set in
// .env locally / Vercel project env in prod.
const url = env.DATABASE_URL;
export const db = url ? drizzle(neon(url), { schema }) : null;

export { schema };
