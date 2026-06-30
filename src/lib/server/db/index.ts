import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { env } from '$env/dynamic/private';

// Single shared db client. DATABASE_URL is provisioned in Neon and set in
// .env locally / Vercel project env in prod. Schema lives in ./schema (added Phase 2).
const url = env.DATABASE_URL;
export const db = url ? drizzle(neon(url)) : null;
