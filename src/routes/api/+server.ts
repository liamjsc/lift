import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * GET /api — public, machine-readable self-description so an agent that only knows the app URL
 * can learn how to authenticate and queue a workout. Human/markdown version: /llms.txt.
 */
export const GET: RequestHandler = async ({ url }) => {
	const base = url.origin;
	return json({
		name: 'lift',
		description: "Queue a user's upcoming strength workout. They open the app and tap Start.",
		docs: `${base}/llms.txt`,
		skill: `${base}/skill.md`, // installable copilot skill (durable role; reads /llms.txt for the live API)
		auth: {
			scheme: 'OAuth 2.0 Device Authorization Grant (RFC 8628), then Bearer token',
			how: 'A headless agent cannot do an interactive redirect. Use the device flow: POST /api/auth/device/code → give the user the verification_uri_complete LINK to open (the code is embedded; they just sign in and click Approve — relay the link since you may run on a different machine) → poll POST /api/auth/device/token until it returns access_token. Send that token as `Authorization: Bearer <access_token>` on the endpoints below. The reference CLI scripts/lift-agent.mjs implements this (`link`).',
			endpoints: {
				deviceCode: { method: 'POST', path: '/api/auth/device/code', body: { client_id: 'string' } },
				deviceToken: {
					method: 'POST',
					path: '/api/auth/device/token',
					body: {
						grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
						device_code: 'string',
						client_id: 'string'
					}
				}
			}
		},
		endpoints: {
			setUpcoming: { method: 'POST', path: '/api/workouts', auth: 'bearer' },
			getUpcoming: { method: 'GET', path: '/api/workouts', auth: 'bearer' },
			clearUpcoming: { method: 'DELETE', path: '/api/workouts', auth: 'bearer' },
			searchExercises: {
				method: 'GET',
				path: '/api/exercises?q=&group=&muscle=&force=&sort=used|name&limit=',
				auth: 'bearer'
			},
			getGoals: { method: 'GET', path: '/api/goals', auth: 'bearer' },
			setGoals: { method: 'POST', path: '/api/goals', auth: 'bearer' },
			importHistory: { method: 'POST', path: '/api/import', auth: 'bearer' },
			listRegimens: { method: 'GET', path: '/api/regimens', auth: 'bearer' },
			createRegimen: { method: 'POST', path: '/api/regimens', auth: 'bearer' },
			updateRegimen: { method: 'PATCH', path: '/api/regimens/:id', auth: 'bearer' },
			createTemplate: { method: 'POST', path: '/api/templates', auth: 'bearer' },
			getTemplate: { method: 'GET', path: '/api/templates/:id', auth: 'bearer' },
			deleteTemplate: { method: 'DELETE', path: '/api/templates/:id', auth: 'bearer' },
			nudgeTemplate: { method: 'PATCH', path: '/api/templates/:id/progress', auth: 'bearer' },
			reorderTemplates: { method: 'POST', path: '/api/regimens/:id/reorder', auth: 'bearer' },
			loadTemplate: { method: 'POST', path: '/api/templates/:id/load', auth: 'bearer' },
			reviewSessions: { method: 'GET', path: '/api/sessions?since=&limit=', auth: 'bearer' },
			logMeals: { method: 'POST', path: '/api/meals', auth: 'bearer' },
			getMeals: { method: 'GET', path: '/api/meals?from=&to=', auth: 'bearer' },
			updateMeal: { method: 'PATCH', path: '/api/meals/:id', auth: 'bearer' },
			deleteMeal: { method: 'DELETE', path: '/api/meals/:id', auth: 'bearer' }
		},
		mealSchema: {
			_: 'The CALLER estimates the macros — lift has no food database and does no lookup. It stores the user\'s own words next to your numbers and totals the day.',
			meals: [
				{
					description: "string, REQUIRED — what the user said they ate, in their words (kept verbatim)",
					slot: "string, optional — free-text label ('breakfast', 'midnight snack'), not an enum",
					date: 'YYYY-MM-DD (optional, defaults to today — the day it was eaten)',
					calories: 'number kcal (optional/null — YOUR estimate)',
					proteinG: 'number grams (optional/null — YOUR estimate)',
					carbsG: 'number grams (optional/null)',
					fatG: 'number grams (optional/null)',
					items: [
						{
							name: 'string',
							qty: "string, free text — '0.25 lb', '3', '1 cup'",
							calories: 'number (optional)',
							proteinG: 'number (optional)',
							carbsG: 'number (optional)',
							fatG: 'number (optional)'
						}
					],
					notes: 'string (optional)'
				}
			]
		},
		templateSchema: {
			regimenId: 'string (from GET/POST /api/regimens)',
			name: 'string (e.g. "Mon – Chest & Delts")',
			exercises: [
				{
					name: 'string — resolved against the catalog + aliases',
					sets: 'integer (target sets, default 3)',
					reps: 'integer (target reps, fixed; omit/null for bodyweight-by-feel)',
					weight: 'number lb (target; omit/null for bodyweight)',
					supersetGroup: 'string, optional — same letter pairs exercises (A1/A2)'
				}
			]
		},
		importSchema: {
			replace: 'boolean (optional; overwrite a workout already imported for the same date+title)',
			workouts: [
				{
					date: 'YYYY-MM-DD (required — the day the workout happened)',
					title: 'string (optional)',
					exercises: [
						{
							name: 'string — resolved against the catalog + aliases',
							sets: [{ weight: 'number, pounds (optional/null for bodyweight)', reps: 'integer (optional/null)' }]
						}
					]
				}
			]
		},
		goalsSchema: {
			goals: 'object mapping Big-6 group (Chest, Back, Shoulders, Arms, Legs, Core) → positive integer of working sets/week; any subset'
		},
		workoutSchema: {
			title: 'string (optional)',
			date: 'YYYY-MM-DD (optional, defaults to today)',
			replace: 'boolean (optional; overwrite an existing upcoming workout, else 409)',
			exercises: [
				{
					name: 'string — resolved against the catalog + aliases (case-insensitive)',
					sets: [{ weight: 'number, pounds (optional/null for bodyweight)', reps: 'integer (optional/null)' }]
				}
			]
		},
		rules: [
			'Weights are in POUNDS. There is no unit field; convert kg → lb before sending.',
			'Only "weight" and "reps" are recognized on a set. Supersets, RPE, tempo, duration, and distance are not supported — model them in the title or omit.',
			'Sets are created UNCOMPLETED — they are the prefill; the user confirms each in the app.',
			'You MUST send this exact shape. Malformed input returns 400 with a "problems" list to fix.',
			'Unknown exercise names return 422 with suggestions; use GET /api/exercises?q= to resolve first.'
		],
		example: {
			title: 'Push day',
			replace: true,
			exercises: [
				{ name: 'Bench press', sets: [{ weight: 135, reps: 8 }, { weight: 135, reps: 8 }] },
				{ name: 'Overhead press', sets: [{ weight: 95, reps: 5 }] },
				{ name: 'Pull-up', sets: [{ reps: 8 }, { reps: 6 }] }
			]
		},
		errors: {
			'400 invalid_workout': 'Body did not match the schema — see "problems".',
			'401': 'Missing/expired token — re-run the device pairing.',
			'409 upcoming_exists': 'An upcoming workout exists — resend with "replace": true.',
			'422 unresolved_exercises': 'Some names did not resolve — see "unresolved[].suggestions".'
		}
	});
};
