/**
 * Reads a JSON request body, refusing it once it passes `maxBytes`. Checks the declared
 * Content-Length first, then counts bytes as they stream in, so an oversized body is never held
 * whole in memory.
 */
export async function readJsonCapped(
	request: Request,
	maxBytes: number
): Promise<{ body: unknown } | { status: 400 | 413 }> {
	if (Number(request.headers.get('content-length') ?? 0) > maxBytes) return { status: 413 };
	const chunks: Uint8Array[] = [];
	let size = 0;
	if (request.body) {
		const reader = request.body.getReader();
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > maxBytes) {
				await reader.cancel();
				return { status: 413 };
			}
			chunks.push(value);
		}
	}
	const bytes = new Uint8Array(size);
	let at = 0;
	for (const c of chunks) {
		bytes.set(c, at);
		at += c.byteLength;
	}
	try {
		return { body: JSON.parse(new TextDecoder().decode(bytes)) };
	} catch {
		return { status: 400 };
	}
}
