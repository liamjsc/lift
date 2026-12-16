/**
 * True when the request carries `Authorization: Bearer <secret>`, compared in constant time.
 * With the secret unset, always false.
 */
export function hasBearer(request: Request, secret: string | undefined): boolean {
	if (!secret) return false;
	const encoder = new TextEncoder();
	const given = encoder.encode(request.headers.get('authorization') ?? '');
	const wanted = encoder.encode(`Bearer ${secret}`);
	if (given.length !== wanted.length) return false;
	let diff = 0;
	for (let i = 0; i < wanted.length; i++) diff |= given[i] ^ wanted[i];
	return diff === 0;
}
