import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from './db';
import {
	regimen,
	workoutTemplate,
	templateExercise,
	workoutSession,
	sessionExercise,
	setEntry,
	exercise,
	feedItem
} from './db/schema';
import {
	resolveExerciseByName,
	searchExercises,
	todayString,
	UnresolvedExercisesError
} from './workout';

/**
 * Workout Templates, Regimens, and the Coach Feed (spec: vault
 * projects/workout-tracker/spec-templates-copilot.md). The coaching agent authors regimens +
 * templates and nudges the per-exercise target weight; the app loads a template into a planned
 * session (snapshotting the target as the "prescription") and displays the feed. All scoped to the
 * authenticated user.
 */

function requireDb() {
	if (!db) throw new Error('DATABASE_URL not configured');
	return db;
}

// ----- Reads --------------------------------------------------------------------------------

export type TemplateExerciseView = {
	id: string;
	exerciseId: string;
	name: string;
	loadType: string;
	orderIndex: number;
	sets: number;
	reps: number | null;
	weight: string | null;
	supersetGroup: string | null;
};
export type TemplateView = {
	id: string;
	name: string;
	notes: string | null;
	orderIndex: number;
	version: number;
	exercises: TemplateExerciseView[];
};
export type RegimenView = {
	id: string;
	name: string;
	notes: string | null;
	isActive: boolean;
	templates: TemplateView[];
};

/** All of the user's regimens (active flagged) with nested templates + target exercises. */
export async function listRegimens(userId: string): Promise<RegimenView[]> {
	const d = requireDb();
	const regs = await d
		.select()
		.from(regimen)
		.where(eq(regimen.userId, userId))
		.orderBy(desc(regimen.isActive), asc(regimen.name));
	if (!regs.length) return [];
	const regIds = regs.map((r) => r.id);
	const tmpls = await d
		.select()
		.from(workoutTemplate)
		.where(inArray(workoutTemplate.regimenId, regIds))
		.orderBy(asc(workoutTemplate.orderIndex), asc(workoutTemplate.createdAt));
	const tmplIds = tmpls.map((t) => t.id);
	const exRows = tmplIds.length
		? await d
				.select({
					id: templateExercise.id,
					templateId: templateExercise.templateId,
					exerciseId: templateExercise.exerciseId,
					name: exercise.name,
					loadType: exercise.loadType,
					orderIndex: templateExercise.orderIndex,
					sets: templateExercise.targetSets,
					reps: templateExercise.targetReps,
					weight: templateExercise.targetWeight,
					supersetGroup: templateExercise.supersetGroup
				})
				.from(templateExercise)
				.innerJoin(exercise, eq(exercise.id, templateExercise.exerciseId))
				.where(inArray(templateExercise.templateId, tmplIds))
				.orderBy(asc(templateExercise.orderIndex))
		: [];

	const exByTmpl = new Map<string, TemplateExerciseView[]>();
	for (const r of exRows) {
		const list = exByTmpl.get(r.templateId) ?? [];
		list.push({
			id: r.id,
			exerciseId: r.exerciseId,
			name: r.name,
			loadType: r.loadType,
			orderIndex: r.orderIndex,
			sets: r.sets,
			reps: r.reps,
			weight: r.weight,
			supersetGroup: r.supersetGroup
		});
		exByTmpl.set(r.templateId, list);
	}
	const tmplByReg = new Map<string, TemplateView[]>();
	for (const t of tmpls) {
		const list = tmplByReg.get(t.regimenId) ?? [];
		list.push({
			id: t.id,
			name: t.name,
			notes: t.notes,
			orderIndex: t.orderIndex,
			version: t.version,
			exercises: exByTmpl.get(t.id) ?? []
		});
		tmplByReg.set(t.regimenId, list);
	}
	return regs.map((r) => ({
		id: r.id,
		name: r.name,
		notes: r.notes,
		isActive: r.isActive,
		templates: tmplByReg.get(r.id) ?? []
	}));
}

/** The user's single active regimen (with templates), or null. */
export async function getActiveRegimen(userId: string): Promise<RegimenView | null> {
	const all = await listRegimens(userId);
	return all.find((r) => r.isActive) ?? null;
}

/** One template with its target exercises (ownership-checked), or null. */
export async function getTemplate(userId: string, templateId: string): Promise<TemplateView | null> {
	const d = requireDb();
	const [t] = await d
		.select()
		.from(workoutTemplate)
		.where(and(eq(workoutTemplate.id, templateId), eq(workoutTemplate.userId, userId)))
		.limit(1);
	if (!t) return null;
	const exRows = await d
		.select({
			id: templateExercise.id,
			exerciseId: templateExercise.exerciseId,
			name: exercise.name,
			loadType: exercise.loadType,
			orderIndex: templateExercise.orderIndex,
			sets: templateExercise.targetSets,
			reps: templateExercise.targetReps,
			weight: templateExercise.targetWeight,
			supersetGroup: templateExercise.supersetGroup
		})
		.from(templateExercise)
		.innerJoin(exercise, eq(exercise.id, templateExercise.exerciseId))
		.where(eq(templateExercise.templateId, templateId))
		.orderBy(asc(templateExercise.orderIndex));
	return {
		id: t.id,
		name: t.name,
		notes: t.notes,
		orderIndex: t.orderIndex,
		version: t.version,
		exercises: exRows
	};
}

// ----- Regimen writes -----------------------------------------------------------------------

/** Create a regimen. If `activate` (default true), it becomes the single active one. */
export async function createRegimen(
	userId: string,
	input: { name: string; notes?: string | null; activate?: boolean }
): Promise<{ id: string }> {
	const d = requireDb();
	const activate = input.activate !== false;
	if (activate) {
		await d.update(regimen).set({ isActive: false }).where(eq(regimen.userId, userId));
	}
	const [row] = await d
		.insert(regimen)
		.values({ userId, name: input.name, notes: input.notes ?? null, isActive: activate })
		.returning({ id: regimen.id });
	return { id: row.id };
}

/** Patch a regimen (rename / notes / make active). Activating deactivates the others. */
export async function updateRegimen(
	userId: string,
	regimenId: string,
	patch: { name?: string; notes?: string | null; isActive?: boolean }
): Promise<boolean> {
	const d = requireDb();
	const [owned] = await d
		.select({ id: regimen.id })
		.from(regimen)
		.where(and(eq(regimen.id, regimenId), eq(regimen.userId, userId)))
		.limit(1);
	if (!owned) return false;
	if (patch.isActive === true) {
		await d.update(regimen).set({ isActive: false }).where(eq(regimen.userId, userId));
	}
	const set: Record<string, unknown> = { updatedAt: new Date() };
	if (patch.name !== undefined) set.name = patch.name;
	if (patch.notes !== undefined) set.notes = patch.notes;
	if (patch.isActive !== undefined) set.isActive = patch.isActive;
	await d.update(regimen).set(set).where(eq(regimen.id, regimenId));
	return true;
}

export async function deleteRegimen(userId: string, regimenId: string): Promise<boolean> {
	const d = requireDb();
	const del = await d
		.delete(regimen)
		.where(and(eq(regimen.id, regimenId), eq(regimen.userId, userId)))
		.returning({ id: regimen.id });
	return del.length > 0;
}

// ----- Template writes ----------------------------------------------------------------------

export type TemplateSpec = {
	regimenId: string;
	name: string;
	notes?: string | null;
	orderIndex?: number;
	exercises: {
		name?: string;
		exerciseId?: string;
		sets?: number;
		reps?: number | null;
		weight?: number | string | null;
		supersetGroup?: string | null;
	}[];
};

function validateExerciseList(raw: unknown, problems: string[]): TemplateSpec['exercises'] {
	if (!Array.isArray(raw) || raw.length === 0) {
		problems.push('"exercises" must be a non-empty array');
		return [];
	}
	const exercises: TemplateSpec['exercises'] = [];
	raw.forEach((exRaw, i) => {
		const at = `exercises[${i}]`;
		if (exRaw == null || typeof exRaw !== 'object') {
			problems.push(`${at} must be an object`);
			return;
		}
		const ex = exRaw as Record<string, unknown>;
		const name = typeof ex.name === 'string' ? ex.name : undefined;
		const exerciseId = typeof ex.exerciseId === 'string' ? ex.exerciseId : undefined;
		if (!name && !exerciseId) problems.push(`${at} needs a "name" (or "exerciseId")`);
		let sets = 3;
		if (ex.sets !== undefined) {
			if (Number.isInteger(ex.sets) && (ex.sets as number) > 0) sets = ex.sets as number;
			else problems.push(`${at}.sets must be a positive integer`);
		}
		let reps: number | null = null;
		if (ex.reps !== undefined && ex.reps !== null) {
			if (Number.isInteger(ex.reps) && (ex.reps as number) > 0) reps = ex.reps as number;
			else problems.push(`${at}.reps must be a positive integer or null`);
		}
		let weight: number | null = null;
		if (ex.weight !== undefined && ex.weight !== null) {
			const n = typeof ex.weight === 'number' ? ex.weight : Number(ex.weight);
			if (!Number.isNaN(n) && n >= 0) weight = n;
			else problems.push(`${at}.weight must be a number (lb) or null`);
		}
		const supersetGroup =
			typeof ex.supersetGroup === 'string' && ex.supersetGroup.trim()
				? ex.supersetGroup.trim()
				: null;
		exercises.push({ name, exerciseId, sets, reps, weight, supersetGroup });
	});
	return exercises;
}

/**
 * Validate + normalize an agent-supplied template body. Strict (→ 400 problems) like the workout
 * validator: one fixed target per exercise (sets × reps @ weight), weight null for bodyweight.
 */
export function validateTemplateSpec(body: unknown): { spec: TemplateSpec } | { problems: string[] } {
	const problems: string[] = [];
	if (body == null || typeof body !== 'object') return { problems: ['body must be a JSON object'] };
	const b = body as Record<string, unknown>;
	if (typeof b.regimenId !== 'string') problems.push('"regimenId" is required');
	if (typeof b.name !== 'string' || !b.name.trim()) problems.push('"name" is required');
	const exercises = validateExerciseList(b.exercises, problems);
	if (problems.length) return { problems };
	return {
		spec: {
			regimenId: b.regimenId as string,
			name: (b.name as string).trim(),
			notes: typeof b.notes === 'string' ? b.notes : null,
			orderIndex: Number.isInteger(b.orderIndex) ? (b.orderIndex as number) : undefined,
			exercises
		}
	};
}

export type TemplatePatchSpec = {
	name?: string;
	notes?: string | null;
	exercises?: TemplateSpec['exercises'];
};

/**
 * Validate a structural-edit body for PATCH /api/templates/:id. All fields optional, but at least
 * one must be present. `exercises`, when given, REPLACES the whole list (same shape as create).
 */
export function validateTemplatePatch(
	body: unknown
): { patch: TemplatePatchSpec } | { problems: string[] } {
	const problems: string[] = [];
	if (body == null || typeof body !== 'object') return { problems: ['body must be a JSON object'] };
	const b = body as Record<string, unknown>;
	const patch: TemplatePatchSpec = {};
	if (b.name !== undefined) {
		if (typeof b.name === 'string' && b.name.trim()) patch.name = b.name.trim();
		else problems.push('"name" must be a non-empty string');
	}
	if (b.notes !== undefined) {
		if (b.notes === null || typeof b.notes === 'string') patch.notes = b.notes;
		else problems.push('"notes" must be a string or null');
	}
	if (b.exercises !== undefined) patch.exercises = validateExerciseList(b.exercises, problems);
	if (problems.length) return { problems };
	if (Object.keys(patch).length === 0)
		return { problems: ['provide at least one of "name", "notes", "exercises"'] };
	return { patch };
}

/** Resolve every exercise line to a catalog id, or throw UnresolvedExercisesError (→ 422). */
async function resolveTemplateExercises(
	exercises: TemplateSpec['exercises']
): Promise<{ exerciseId: string; ex: TemplateSpec['exercises'][number] }[]> {
	const resolved: { exerciseId: string; ex: TemplateSpec['exercises'][number] }[] = [];
	const unresolved: { name: string; suggestions: string[] }[] = [];
	for (const ex of exercises) {
		let id = ex.exerciseId ?? null;
		if (!id && ex.name) id = await resolveExerciseByName(ex.name);
		if (!id) {
			const sugg = ex.name ? await searchExercises(ex.name, 5) : [];
			unresolved.push({ name: ex.name ?? '(no name)', suggestions: sugg.map((s) => s.name) });
		} else resolved.push({ exerciseId: id, ex });
	}
	if (unresolved.length) throw new UnresolvedExercisesError(unresolved);
	return resolved;
}

/** Create a template under a regimen. Resolves all exercise names first (422 on any miss). */
export async function createTemplate(userId: string, spec: TemplateSpec): Promise<{ id: string }> {
	const d = requireDb();
	const [reg] = await d
		.select({ id: regimen.id })
		.from(regimen)
		.where(and(eq(regimen.id, spec.regimenId), eq(regimen.userId, userId)))
		.limit(1);
	if (!reg) throw new Error('regimen not found');

	const resolved = await resolveTemplateExercises(spec.exercises);

	// Position at the end of the regimen unless an explicit orderIndex is given, so a template's
	// place in the sequence is stable (not creation-order roulette).
	let orderIndex = spec.orderIndex;
	if (orderIndex === undefined) {
		const last = await d
			.select({ o: workoutTemplate.orderIndex })
			.from(workoutTemplate)
			.where(eq(workoutTemplate.regimenId, spec.regimenId))
			.orderBy(desc(workoutTemplate.orderIndex))
			.limit(1);
		orderIndex = last.length ? last[0].o + 1 : 0;
	}

	const [tmpl] = await d
		.insert(workoutTemplate)
		.values({
			userId,
			regimenId: spec.regimenId,
			name: spec.name,
			notes: spec.notes ?? null,
			orderIndex
		})
		.returning({ id: workoutTemplate.id });

	await d.insert(templateExercise).values(
		resolved.map((r, i) => ({
			templateId: tmpl.id,
			exerciseId: r.exerciseId,
			orderIndex: i,
			targetSets: r.ex.sets ?? 3,
			targetReps: r.ex.reps ?? null,
			targetWeight: r.ex.weight == null ? null : String(r.ex.weight),
			supersetGroup: r.ex.supersetGroup ?? null
		}))
	);
	return { id: tmpl.id };
}

/**
 * Structural edit in place (PATCH /api/templates/:id): rename, re-note, and/or REPLACE the whole
 * exercise list — keeping the template's id, regimen slot, and orderIndex, so past sessions'
 * `templateId` labels and the regimen's sequence survive (unlike delete + recreate). Bumps
 * `version`. Returns the updated template, or null if not found/owned.
 */
export async function updateTemplate(
	userId: string,
	templateId: string,
	patch: TemplatePatchSpec
): Promise<TemplateView | null> {
	const d = requireDb();
	const [t] = await d
		.select({ id: workoutTemplate.id, version: workoutTemplate.version })
		.from(workoutTemplate)
		.where(and(eq(workoutTemplate.id, templateId), eq(workoutTemplate.userId, userId)))
		.limit(1);
	if (!t) return null;

	if (patch.exercises) {
		const resolved = await resolveTemplateExercises(patch.exercises);
		await d.delete(templateExercise).where(eq(templateExercise.templateId, templateId));
		await d.insert(templateExercise).values(
			resolved.map((r, i) => ({
				templateId,
				exerciseId: r.exerciseId,
				orderIndex: i,
				targetSets: r.ex.sets ?? 3,
				targetReps: r.ex.reps ?? null,
				targetWeight: r.ex.weight == null ? null : String(r.ex.weight),
				supersetGroup: r.ex.supersetGroup ?? null
			}))
		);
	}
	const set: Record<string, unknown> = { version: t.version + 1, updatedAt: new Date() };
	if (patch.name !== undefined) set.name = patch.name;
	if (patch.notes !== undefined) set.notes = patch.notes;
	await d.update(workoutTemplate).set(set).where(eq(workoutTemplate.id, templateId));
	return getTemplate(userId, templateId);
}

export async function deleteTemplate(userId: string, templateId: string): Promise<boolean> {
	const d = requireDb();
	const del = await d
		.delete(workoutTemplate)
		.where(and(eq(workoutTemplate.id, templateId), eq(workoutTemplate.userId, userId)))
		.returning({ id: workoutTemplate.id });
	return del.length > 0;
}

/** Set the order of a regimen's templates. `orderedIds` = template ids in the desired sequence. */
export async function reorderTemplates(
	userId: string,
	regimenId: string,
	orderedIds: string[]
): Promise<boolean> {
	const d = requireDb();
	const [reg] = await d
		.select({ id: regimen.id })
		.from(regimen)
		.where(and(eq(regimen.id, regimenId), eq(regimen.userId, userId)))
		.limit(1);
	if (!reg) return false;
	for (let i = 0; i < orderedIds.length; i++) {
		await d
			.update(workoutTemplate)
			.set({ orderIndex: i, updatedAt: new Date() })
			.where(
				and(
					eq(workoutTemplate.id, orderedIds[i]),
					eq(workoutTemplate.regimenId, regimenId),
					eq(workoutTemplate.userId, userId)
				)
			);
	}
	return true;
}

/**
 * Nudge a template's per-exercise targets (the everyday coaching write). Each change identifies an
 * exercise (by name or exerciseId) already in the template and sets any of weight/reps/sets. Bumps
 * the template's `version`. Returns the updated template.
 */
export async function nudgeTemplate(
	userId: string,
	templateId: string,
	changes: {
		name?: string;
		exerciseId?: string;
		weight?: number | string | null;
		reps?: number | null;
		sets?: number;
	}[]
): Promise<TemplateView | null> {
	const d = requireDb();
	const [t] = await d
		.select({ id: workoutTemplate.id, version: workoutTemplate.version })
		.from(workoutTemplate)
		.where(and(eq(workoutTemplate.id, templateId), eq(workoutTemplate.userId, userId)))
		.limit(1);
	if (!t) return null;

	for (const c of changes) {
		let exId = c.exerciseId ?? null;
		if (!exId && c.name) exId = await resolveExerciseByName(c.name);
		if (!exId) continue;
		const set: Record<string, unknown> = {};
		if (c.weight !== undefined) set.targetWeight = c.weight == null ? null : String(c.weight);
		if (c.reps !== undefined) set.targetReps = c.reps;
		if (c.sets !== undefined) set.targetSets = c.sets;
		if (Object.keys(set).length === 0) continue;
		await d
			.update(templateExercise)
			.set(set)
			.where(and(eq(templateExercise.templateId, templateId), eq(templateExercise.exerciseId, exId)));
	}
	await d
		.update(workoutTemplate)
		.set({ version: t.version + 1, updatedAt: new Date() })
		.where(eq(workoutTemplate.id, templateId));
	return getTemplate(userId, templateId);
}

// ----- Load a template into the upcoming (planned) session ----------------------------------

/**
 * Load a template into the user's upcoming (planned) workout: replace any existing planned session,
 * then create one pre-filled from the template's CURRENT baseline. Each set's weight/reps start at
 * the target (the prefill) AND the target is snapshotted onto `target_weight`/`target_reps` so it
 * survives the user editing actuals — powering the "↑ since last" marker and "beat target?" signal.
 */
export async function loadTemplate(
	userId: string,
	templateId: string
): Promise<{ sessionId: string } | null> {
	const d = requireDb();
	const tmpl = await getTemplate(userId, templateId);
	if (!tmpl) return null;

	await d
		.delete(workoutSession)
		.where(and(eq(workoutSession.userId, userId), eq(workoutSession.status, 'planned')));

	const [ws] = await d
		.insert(workoutSession)
		.values({
			userId,
			date: todayString(),
			title: tmpl.name,
			status: 'planned',
			source: 'template',
			templateId
		})
		.returning({ id: workoutSession.id });
	const sessionId = ws.id;

	for (let i = 0; i < tmpl.exercises.length; i++) {
		const te = tmpl.exercises[i];
		const [se] = await d
			.insert(sessionExercise)
			.values({ sessionId, exerciseId: te.exerciseId, orderIndex: i, supersetGroup: te.supersetGroup })
			.returning({ id: sessionExercise.id });
		const nSets = Math.max(1, te.sets);
		await d.insert(setEntry).values(
			Array.from({ length: nSets }, (_, j) => ({
				sessionExerciseId: se.id,
				orderIndex: j,
				weight: te.weight, // prefill = target
				reps: te.reps,
				targetWeight: te.weight, // snapshot
				targetReps: te.reps
			}))
		);
	}
	return { sessionId };
}

// ----- Coach Feed ---------------------------------------------------------------------------

export type FeedItemView = {
	id: string;
	author: string;
	type: string;
	body: string | null;
	data: unknown;
	createdAt: string;
};

export async function getFeed(userId: string, limit = 30): Promise<FeedItemView[]> {
	const d = requireDb();
	const rows = await d
		.select()
		.from(feedItem)
		.where(eq(feedItem.userId, userId))
		.orderBy(desc(feedItem.createdAt))
		.limit(limit);
	return rows.map((r) => ({
		id: r.id,
		author: r.author,
		type: r.type,
		body: r.body,
		data: r.data,
		createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt)
	}));
}

export async function postFeed(
	userId: string,
	input: { body?: string | null; data?: unknown; type?: string; author?: string }
): Promise<{ id: string }> {
	const d = requireDb();
	const [row] = await d
		.insert(feedItem)
		.values({
			userId,
			author: input.author ?? 'coach',
			type: input.type ?? 'coach_note',
			body: input.body ?? null,
			data: input.data ?? null
		})
		.returning({ id: feedItem.id });
	return { id: row.id };
}

export async function deleteFeedItem(userId: string, id: string): Promise<boolean> {
	const d = requireDb();
	const rows = await d
		.delete(feedItem)
		.where(and(eq(feedItem.userId, userId), eq(feedItem.id, id)))
		.returning({ id: feedItem.id });
	return rows.length > 0;
}
