/**
 * Curated movement registry from the vault (projects/fitness/exercises.md + the actual
 * log vocabulary, both the table format and the bold format). These are AUTHORITATIVE:
 * hand-assigned `loadType`, and aliases that cover every string the logs use, so the
 * Phase 3 importer can resolve them. free-exercise-db is layered on top for breadth and
 * never overrides these.
 *
 * loadType drives volume math (see the set_volume view):
 *   barbell/machine/cable/plate_loaded/bodyweight_plus → weight×reps
 *   dumbbell_per_hand → weight×reps×2
 *   bodyweight → 0
 *   dumbbell_total → single DB, weight×reps
 *
 * `parent` (slug) groups genuine variants for trend rollups.
 *
 * `muscle`, `secondary`, `force`, and `mechanic` use free-exercise-db's vocabulary, so these rows
 * filter in the exercise picker exactly like the catalog rows do.
 */
export const vaultMovements = [
	// ---- Lower body ----
	{ slug: 'back-squat', name: 'Back squat', loadType: 'barbell', category: 'strength', muscle: 'quadriceps', secondary: ['glutes', 'hamstrings'], force: 'push', mechanic: 'compound',
		aliases: ['squat', 'back squat', 'barbell squat'] },
	{ slug: 'romanian-deadlift', name: 'Romanian deadlift', loadType: 'barbell', category: 'strength', muscle: 'hamstrings', secondary: ['glutes', 'lower back'], force: 'pull', mechanic: 'compound',
		aliases: ['rdl', 'romanian deadlift', 'romanian deadlifts'] },
	{ slug: 'single-leg-rdl', name: 'Single-leg RDL', loadType: 'dumbbell_per_hand', category: 'strength', muscle: 'hamstrings', secondary: ['glutes', 'lower back'], force: 'pull', mechanic: 'compound',
		parent: 'romanian-deadlift', aliases: ['single-leg rdl', 'single leg rdl', 'sl rdl'] },
	{ slug: 'bulgarian-split-squat', name: 'Bulgarian split squat', loadType: 'dumbbell_per_hand', category: 'strength', muscle: 'quadriceps', secondary: ['glutes', 'hamstrings'], force: 'push', mechanic: 'compound',
		aliases: ['bss', 'bulgarian split squat', 'bulgarian split squats', 'split squat', 'split squats'] },
	{ slug: 'walking-lunge', name: 'Walking lunge', loadType: 'bodyweight', category: 'strength', muscle: 'quadriceps', secondary: ['glutes', 'hamstrings'], force: 'push', mechanic: 'compound',
		aliases: ['walking lunge', 'walking lunges', 'lunge', 'lunges', 'reverse lunge', 'reverse lunges'] },
	{ slug: 'standing-calf-raise', name: 'Standing calf raise', loadType: 'plate_loaded', category: 'strength', muscle: 'calves', secondary: [], force: 'push', mechanic: 'isolation',
		aliases: ['calf raise', 'calf raises', 'standing calf raise', 'standing calf raises'] },

	// ---- Horizontal push ----
	{ slug: 'bench-press', name: 'Bench press', loadType: 'barbell', category: 'strength', muscle: 'chest', secondary: ['shoulders', 'triceps'], force: 'push', mechanic: 'compound',
		aliases: ['bench press', 'bench', 'barbell bench press', 'flat bench', 'flat bench press'] },
	{ slug: 'close-grip-bench', name: 'Close-grip bench press', loadType: 'barbell', category: 'strength', muscle: 'triceps', secondary: ['chest', 'shoulders'], force: 'push', mechanic: 'compound',
		parent: 'bench-press', aliases: ['close-grip bench', 'close grip bench', 'cgbp', 'close-grip bench press'] },

	// ---- Vertical push ----
	{ slug: 'overhead-press', name: 'Overhead press', loadType: 'barbell', category: 'strength', muscle: 'shoulders', secondary: ['triceps'], force: 'push', mechanic: 'compound',
		aliases: ['ohp', 'overhead press', 'barbell ohp', 'military press', 'standing press'] },
	// NOTE: seated shoulder press load_type is a flagged build-time question — the logs
	// record a single number ("40 lb"); assumed dumbbell-per-hand. Revisit if it was a machine.
	{ slug: 'seated-shoulder-press', name: 'Seated shoulder press', loadType: 'dumbbell_per_hand', category: 'strength', muscle: 'shoulders', secondary: ['triceps'], force: 'push', mechanic: 'compound',
		aliases: ['seated shoulder press', 'seated db press', 'seated dumbbell press', 'shoulder press'] },

	// ---- Horizontal pull ----
	{ slug: 'barbell-row', name: 'Barbell row', loadType: 'barbell', category: 'strength', muscle: 'middle back', secondary: ['lats', 'biceps', 'shoulders'], force: 'pull', mechanic: 'compound',
		aliases: ['barbell row', 'barbell rows', 'bent-over row', 'bent over row', 'pendlay row'] },
	{ slug: 'dumbbell-row', name: 'Dumbbell row', loadType: 'dumbbell_per_hand', category: 'strength', muscle: 'middle back', secondary: ['lats', 'biceps', 'shoulders'], force: 'pull', mechanic: 'compound',
		aliases: ['db row', 'db rows', 'dumbbell row', 'dumbbell rows', 'single-arm db row', 'single arm db row'] },
	{ slug: 'face-pull', name: 'Face pull', loadType: 'cable', category: 'strength', muscle: 'shoulders', secondary: ['middle back', 'traps'], force: 'pull', mechanic: 'compound',
		aliases: ['face pull', 'face pulls'] },

	// ---- Vertical pull ----
	{ slug: 'pull-up', name: 'Pull-up', loadType: 'bodyweight', category: 'strength', muscle: 'lats', secondary: ['middle back', 'biceps'], force: 'pull', mechanic: 'compound',
		aliases: ['pull-up', 'pull-ups', 'pullup', 'pullups', 'false-grip pull-ups', 'false grip pull-ups'] },
	{ slug: 'chin-up', name: 'Chin-up', loadType: 'bodyweight', category: 'strength', muscle: 'lats', secondary: ['middle back', 'biceps'], force: 'pull', mechanic: 'compound',
		aliases: ['chin-up', 'chin-ups', 'chinup', 'chinups', 'neutral grip pull-ups', 'neutral-grip pull-ups'] },

	// ---- Delts ----
	{ slug: 'lateral-raise', name: 'Lateral raise', loadType: 'dumbbell_per_hand', category: 'strength', muscle: 'shoulders', secondary: [], force: 'push', mechanic: 'isolation',
		aliases: ['lateral raise', 'lateral raises', 'lat raises', 'side raise', 'side raises', 'standing lateral raise'] },
	{ slug: 'incline-lateral-raise', name: 'Incline lateral raise', loadType: 'dumbbell_per_hand', category: 'strength', muscle: 'shoulders', secondary: [], force: 'push', mechanic: 'isolation',
		parent: 'lateral-raise', aliases: ['incline lateral raise', 'incline lateral raises'] },
	{ slug: 'rear-delt-fly', name: 'Rear delt fly', loadType: 'dumbbell_per_hand', category: 'strength', muscle: 'shoulders', secondary: ['middle back', 'traps'], force: 'pull', mechanic: 'isolation',
		aliases: ['rear delt fly', 'rear delt flye', 'rear delt flyes', 'reverse fly', 'reverse flye'] },

	// ---- Biceps ----
	{ slug: 'barbell-curl', name: 'Barbell curl', loadType: 'barbell', category: 'strength', muscle: 'biceps', secondary: ['forearms'], force: 'pull', mechanic: 'isolation',
		aliases: ['barbell curl', 'barbell curls', 'bb curl', 'bb curls'] },
	{ slug: 'ez-bar-curl', name: 'EZ-bar curl', loadType: 'barbell', category: 'strength', muscle: 'biceps', secondary: ['forearms'], force: 'pull', mechanic: 'isolation',
		parent: 'barbell-curl', aliases: ['ez-bar curl', 'ez bar curl', 'ez-bar curls'] },
	{ slug: 'dumbbell-curl', name: 'Dumbbell curl', loadType: 'dumbbell_per_hand', category: 'strength', muscle: 'biceps', secondary: ['forearms'], force: 'pull', mechanic: 'isolation',
		aliases: ['db curl', 'db curls', 'dumbbell curl', 'dumbbell curls'] },
	{ slug: 'hammer-curl', name: 'Hammer curl', loadType: 'dumbbell_per_hand', category: 'strength', muscle: 'biceps', secondary: ['forearms'], force: 'pull', mechanic: 'isolation',
		aliases: ['hammer curl', 'hammer curls'] },
	{ slug: 'cross-body-hammer-curl', name: 'Cross-body hammer curl', loadType: 'dumbbell_per_hand', category: 'strength', muscle: 'biceps', secondary: ['forearms'], force: 'pull', mechanic: 'isolation',
		parent: 'hammer-curl', aliases: ['cross-body hammer curl', 'cross-body hammer curls', 'crossbody hammer curl'] },

	// ---- Triceps ----
	{ slug: 'overhead-db-extension', name: 'Overhead dumbbell extension', loadType: 'dumbbell_total', category: 'strength', muscle: 'triceps', secondary: [], force: 'push', mechanic: 'isolation',
		aliases: ['overhead db extension', 'overhead dumbbell extension', 'tricep extension', 'triceps extension', 'overhead tricep extension'] },
	{ slug: 'skullcrusher', name: 'Skullcrusher', loadType: 'barbell', category: 'strength', muscle: 'triceps', secondary: [], force: 'push', mechanic: 'isolation',
		aliases: ['skullcrusher', 'skullcrushers', 'lying tricep extension'] },
	{ slug: 'db-kickback', name: 'Dumbbell kickback', loadType: 'dumbbell_per_hand', category: 'strength', muscle: 'triceps', secondary: [], force: 'push', mechanic: 'isolation',
		aliases: ['db kickback', 'db kickbacks', 'dumbbell kickback', 'dumbbell kickbacks', 'tricep kickback', 'tricep kickbacks'] },

	// ---- Core ----
	{ slug: 'hanging-leg-raise', name: 'Hanging leg raise', loadType: 'bodyweight', category: 'strength', muscle: 'abdominals', secondary: [], force: 'pull', mechanic: 'isolation',
		aliases: ['hanging leg raise', 'hanging leg raises', 'leg raise', 'leg raises'] },

	// ---- Plyometrics ----
	{ slug: 'box-jump', name: 'Box jump', loadType: 'bodyweight', category: 'plyometrics', muscle: 'quadriceps', secondary: ['calves', 'glutes', 'hamstrings'], force: 'push', mechanic: 'compound',
		aliases: ['box jump', 'box jumps'] },
	{ slug: 'depth-drop', name: 'Depth drop', loadType: 'bodyweight', category: 'plyometrics', muscle: 'quadriceps', secondary: ['calves', 'glutes'], force: 'push', mechanic: 'compound',
		aliases: ['depth drop', 'depth drops'] },
	{ slug: 'vertical-jump', name: 'Vertical jump', loadType: 'bodyweight', category: 'plyometrics', muscle: 'quadriceps', secondary: ['calves', 'glutes', 'hamstrings'], force: 'push', mechanic: 'compound',
		aliases: ['vertical jump', 'vertical jumps'] },
	{ slug: 'jump-rope', name: 'Jump rope', loadType: 'bodyweight', category: 'conditioning', muscle: 'calves', secondary: ['quadriceps'], force: 'push', mechanic: 'compound',
		aliases: ['jump rope', 'jump ropes'] },

	// ---- Mobility / conditioning / sport (so imports resolve instead of erroring) ----
	{ slug: 'dead-hang', name: 'Dead hang', loadType: 'bodyweight', category: 'mobility', muscle: 'forearms', secondary: ['lats', 'shoulders'], force: 'static', mechanic: 'isolation',
		aliases: ['dead hang', 'dead hangs'] },
	{ slug: 'basketball', name: 'Basketball', loadType: 'bodyweight', category: 'conditioning', muscle: 'cardio', secondary: [], force: null, mechanic: null,
		aliases: ['basketball'] }
];
