/**
 * lift's cross-site request policy, enforced in hooks.server.ts. SvelteKit's own form check is off
 * (`trustedOrigins: ['*']` in vite.config.ts) because it runs before hooks and can't exempt paths,
 * and the OAuth token endpoint takes form POSTs from servers that send no Origin.
 */

// Paths other servers POST to without a browser Origin. /mcp only accepts bearer tokens, so a
// cross-site page can't ride a session there.
const CROSS_SITE_ALLOWED = new Set([
	'/mcp',
	'/api/auth/mcp/token',
	'/api/auth/mcp/register',
	'/api/auth/device/code',
	'/api/auth/device/token'
]);
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const FORM_TYPES = new Set(['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain']);

type CrossSiteRequest = {
	method: string;
	path: string;
	origin: string | null;
	contentType: string | null;
	selfOrigin: string;
};

const isJsonApi = (path: string) =>
	path === '/mcp' ||
	(path.startsWith('/api/') && !path.startsWith('/api/auth/')) ||
	path.endsWith('/api');

/**
 * 403 for a write from another origin, or a form-type write with no Origin (as SvelteKit's check
 * did). 415 for a write to a JSON API whose body isn't JSON; a write with no body passes. null
 * when the request may proceed.
 */
export function crossSiteRefusal(req: CrossSiteRequest): 403 | 415 | null {
	const { method, path, origin, contentType, selfOrigin } = req;
	if (SAFE_METHODS.has(method)) return null;
	const type = contentType?.split(';')[0].trim().toLowerCase() || null;
	const foreign = origin !== null || (type !== null && FORM_TYPES.has(type));
	if (!CROSS_SITE_ALLOWED.has(path) && origin !== selfOrigin && foreign) return 403;
	if (isJsonApi(path) && type !== null && type !== 'application/json') return 415;
	return null;
}
