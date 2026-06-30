/// <reference types="@sveltejs/kit" />
/// <reference lib="webworker" />
import { build, files, version } from '$service-worker';

// Thin offline floor (Phase 6): precache the app shell + static assets; serve cached app
// when the network is unavailable. API/auth requests always go to the network.
const sw = self as unknown as ServiceWorkerGlobalScope;
const CACHE = `lift-${version}`;
const ASSETS = [...build, ...files];

sw.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((c) => c.addAll(ASSETS))
			.then(() => sw.skipWaiting())
	);
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
			await sw.clients.claim();
		})()
	);
});

function isApi(pathname: string): boolean {
	return pathname.startsWith('/api') || pathname.startsWith('/workout/api');
}

sw.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET') return;
	const url = new URL(request.url);
	if (url.origin !== sw.location.origin) return;
	if (isApi(url.pathname)) return; // never cache API/auth — always network

	// Built assets are content-hashed → cache-first.
	if (ASSETS.includes(url.pathname)) {
		event.respondWith(caches.match(request).then((cached) => cached ?? fetch(request)));
		return;
	}

	// Pages: network-first, falling back to the cached shell when offline.
	event.respondWith(
		(async () => {
			try {
				const res = await fetch(request);
				if (res.ok && request.mode === 'navigate') {
					const c = await caches.open(CACHE);
					c.put(request, res.clone());
				}
				return res;
			} catch {
				const cached = (await caches.match(request)) ?? (await caches.match('/workout'));
				if (cached) return cached;
				throw new Error('offline and no cached response');
			}
		})()
	);
});
