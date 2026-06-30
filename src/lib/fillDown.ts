// Pure "fill-down" logic for the active-workout screen: when a set's weight or reps is edited, the
// new value carries forward to the later sets in that exercise that haven't been logged yet, so you
// only type the change once. Completed (checked) sets are logged facts and are never overwritten.
// Kept dependency-free so it's trivial to unit-test.

export type FillDownSet = {
	id: string;
	weight: string | null;
	reps: number | null;
	completedAt: string | null;
};
export type FillPatch = { weight?: string | null; reps?: number | null };

/**
 * Given a set list, the index of the edited set, and the field(s) that changed, return the patches
 * to apply to each later not-yet-completed set whose value differs. Returns [] when nothing needs
 * to change (e.g. the later sets already match, or there are none).
 */
export function planFillDown(
	sets: FillDownSet[],
	fromIndex: number,
	patch: FillPatch
): { id: string; patch: FillPatch }[] {
	const out: { id: string; patch: FillPatch }[] = [];
	for (let i = fromIndex + 1; i < sets.length; i++) {
		const s = sets[i];
		if (s.completedAt != null) continue; // already logged — leave it alone
		const p: FillPatch = {};
		if ('weight' in patch && s.weight !== (patch.weight ?? null)) p.weight = patch.weight ?? null;
		if ('reps' in patch && s.reps !== (patch.reps ?? null)) p.reps = patch.reps ?? null;
		if ('weight' in p || 'reps' in p) out.push({ id: s.id, patch: p });
	}
	return out;
}
