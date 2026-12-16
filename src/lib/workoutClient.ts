import type { CatalogExercise } from './exerciseQuery';

// Browser-side wrappers for the /workout/api mutation endpoint. Each helper performs the
// network round-trip and returns the server's canonical row(s); callers do optimistic UI
// and reconcile ids/values from the response.

export type SetRow = {
	id: string;
	orderIndex: number;
	weight: string | null;
	reps: number | null;
	completedAt: string | null;
};

export type PrevSet = { weight: string | null; reps: number | null };

export type ExerciseCard = {
	sessionExerciseId: string;
	exerciseId: string;
	name: string;
	loadType: string;
	orderIndex: number;
	supersetGroup: string | null;
	sets: SetRow[];
	previous: PrevSet[];
	previousDate: string | null;
};

async function post<T>(payload: Record<string, unknown>): Promise<T> {
	const res = await fetch('/workout/api', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(payload)
	});
	if (!res.ok) {
		const msg = await res.text().catch(() => res.statusText);
		throw new Error(msg || `request failed (${res.status})`);
	}
	return res.json() as Promise<T>;
}

// --- Thin offline floor: a retry queue for set updates (idempotent by setId). -------------
// Completing/editing a set in a gym dead-zone is the case worth surviving. updateSet is
// last-write-wins per setId, so retrying is safe; non-idempotent ops (add/remove) are not
// queued — they surface an error instead.
type SetPatch = { weight?: string | null; reps?: number | null; completed?: boolean };
const RETRY_KEY = 'lift.setRetryQueue';

function loadQueue(): Record<string, SetPatch> {
	if (typeof localStorage === 'undefined') return {};
	try {
		return JSON.parse(localStorage.getItem(RETRY_KEY) || '{}');
	} catch {
		return {};
	}
}
function saveQueue(q: Record<string, SetPatch>) {
	if (typeof localStorage !== 'undefined') localStorage.setItem(RETRY_KEY, JSON.stringify(q));
}
function enqueue(setId: string, patch: SetPatch) {
	const q = loadQueue();
	q[setId] = { ...q[setId], ...patch };
	saveQueue(q);
}
function dequeue(setId: string) {
	const q = loadQueue();
	delete q[setId];
	saveQueue(q);
}

async function rawUpdateSet(setId: string, patch: SetPatch): Promise<SetRow> {
	const res = await fetch('/workout/api', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ action: 'updateSet', setId, ...patch })
	});
	if (!res.ok) throw new Error((await res.text().catch(() => res.statusText)) || `failed ${res.status}`);
	return (await res.json()).set as SetRow;
}

/** Re-send any queued set updates. Stops on the first network failure (still offline). */
export async function flushRetryQueue(): Promise<void> {
	if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
	for (const [setId, patch] of Object.entries(loadQueue())) {
		try {
			await rawUpdateSet(setId, patch);
			dequeue(setId);
		} catch (e) {
			if (e instanceof TypeError) return; // network down — keep the rest queued
			dequeue(setId); // permanent (HTTP) error — drop so it can't loop forever
		}
	}
}

// The picker's catalog, fetched once and reused across opens. Finishing a workout changes the
// usage counts, so it drops the copy.
let catalogCache: Promise<CatalogExercise[]> | null = null;

async function fetchCatalog(): Promise<CatalogExercise[]> {
	const res = await fetch('/api/exercises?sort=used&limit=1000');
	if (!res.ok) throw new Error('could not load exercises');
	return ((await res.json()) as { results: CatalogExercise[] }).results;
}

export const api = {
	addExercise: (exerciseId: string) =>
		post<{ card: ExerciseCard }>({ action: 'addExercise', exerciseId }).then((r) => r.card),
	removeExercise: (sessionExerciseId: string) =>
		post<{ ok: true }>({ action: 'removeExercise', sessionExerciseId }),
	reorderExercises: (orderedIds: string[]) =>
		post<{ ok: true }>({ action: 'reorderExercises', orderedIds }),
	addSet: (sessionExerciseId: string, init?: { weight?: string | null; reps?: number | null }) =>
		post<{ set: SetRow }>({ action: 'addSet', sessionExerciseId, ...init }).then((r) => r.set),
	updateSet: async (setId: string, patch: SetPatch): Promise<SetRow> => {
		try {
			const set = await rawUpdateSet(setId, patch);
			void flushRetryQueue(); // opportunistically drain anything queued earlier
			return set;
		} catch (e) {
			if (e instanceof TypeError) {
				// Offline: queue for retry and optimistically echo the patch so the UI holds.
				enqueue(setId, patch);
				return {
					id: setId,
					orderIndex: 0,
					weight: patch.weight ?? null,
					reps: patch.reps ?? null,
					completedAt: patch.completed ? new Date().toISOString() : null
				};
			}
			throw e;
		}
	},
	deleteSet: (setId: string) => post<{ ok: true }>({ action: 'deleteSet', setId }),
	/** Today's empty session, unless a planned or in-progress one already leads (then that one). */
	newWorkout: () =>
		post<{ status: 'planned' | 'active'; title: string | null }>({ action: 'newWorkout' }),
	setTitle: (title: string) => post<{ title: string | null }>({ action: 'setTitle', title }).then((r) => r.title),
	startWorkout: () => post<{ ok: true }>({ action: 'startWorkout' }),
	finishWorkout: () => {
		catalogCache = null;
		return post<{ ok: true; sessionId: string | null }>({ action: 'finishWorkout' });
	},
	/** The whole catalog with the user's usage, for the picker to filter on the phone. */
	catalog: (): Promise<CatalogExercise[]> =>
		(catalogCache ??= fetchCatalog().catch((e) => {
			catalogCache = null;
			throw e;
		}))
};

/** Format a previous set for the read-only "Previous" column, e.g. "135 × 8". */
export function formatPrev(p: PrevSet | undefined): string {
	if (!p) return '—';
	const w = p.weight == null ? null : Number(p.weight);
	const wStr = w == null ? null : Number.isInteger(w) ? String(w) : String(w);
	if (wStr != null && p.reps != null) return `${wStr} × ${p.reps}`;
	if (wStr != null) return `${wStr}`;
	if (p.reps != null) return `${p.reps} reps`;
	return '—';
}

/** Trim trailing ".00" the numeric column adds, for display in the editable field. */
export function displayWeight(w: string | null): string {
	if (w == null) return '';
	const n = Number(w);
	return Number.isNaN(n) ? w : String(n);
}

// Flush queued set updates when connectivity returns (and once on load).
if (typeof window !== 'undefined') {
	window.addEventListener('online', () => void flushRetryQueue());
	void flushRetryQueue();
}
