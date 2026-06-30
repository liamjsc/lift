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
	sets: SetRow[];
	previous: PrevSet[];
	previousDate: string | null;
};

export type ExerciseSearchResult = {
	id: string;
	name: string;
	loadType: string;
	equipment: string | null;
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

export const api = {
	addExercise: (exerciseId: string) =>
		post<{ card: ExerciseCard }>({ action: 'addExercise', exerciseId }).then((r) => r.card),
	removeExercise: (sessionExerciseId: string) =>
		post<{ ok: true }>({ action: 'removeExercise', sessionExerciseId }),
	reorderExercises: (orderedIds: string[]) =>
		post<{ ok: true }>({ action: 'reorderExercises', orderedIds }),
	addSet: (sessionExerciseId: string, init?: { weight?: string | null; reps?: number | null }) =>
		post<{ set: SetRow }>({ action: 'addSet', sessionExerciseId, ...init }).then((r) => r.set),
	updateSet: (
		setId: string,
		patch: { weight?: string | null; reps?: number | null; completed?: boolean }
	) => post<{ set: SetRow }>({ action: 'updateSet', setId, ...patch }).then((r) => r.set),
	deleteSet: (setId: string) => post<{ ok: true }>({ action: 'deleteSet', setId }),
	startWorkout: () => post<{ ok: true }>({ action: 'startWorkout' }),
	finishWorkout: () => post<{ ok: true }>({ action: 'finishWorkout' }),
	search: async (q: string): Promise<ExerciseSearchResult[]> => {
		const res = await fetch(`/workout/api?q=${encodeURIComponent(q)}`);
		if (!res.ok) throw new Error('search failed');
		const data = (await res.json()) as { results: ExerciseSearchResult[] };
		return data.results;
	}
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
