const PLACEHOLDER_ORIGIN = 'https://lift.invalid';

/**
 * A post-login destination from a query string, kept on this site. Accepts a path that starts
 * with `/` but not `//` or `/\`, then resolves it the way a browser would (which drops tabs and
 * newlines and reads `\` as `/`) and rejects anything that lands on another origin.
 */
export function safeRedirect(target: string | null | undefined, fallback = '/workout'): string {
	if (!target || !target.startsWith('/') || target.startsWith('//') || target.startsWith('/\\')) {
		return fallback;
	}
	let url: URL;
	try {
		url = new URL(target, PLACEHOLDER_ORIGIN);
	} catch {
		return fallback;
	}
	if (url.origin !== PLACEHOLDER_ORIGIN) return fallback;
	return url.pathname + url.search + url.hash;
}
