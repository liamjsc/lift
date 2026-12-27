import Anthropic from '@anthropic-ai/sdk';
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';
import { env } from '$env/dynamic/private';

/** Asks Claude for JSON on lift's own API key. The caller checks the JSON; this names what went wrong. */

const MODEL = 'claude-sonnet-5-6';
const TRY_MS = 50_000;
/** Covers both tries and the wait between them, which a `retry-after` header can stretch. */
const DEADLINE_MS = 110_000;

export type ClaudeFailure = 'no_credits' | 'refused' | 'unavailable' | 'bad_answer';
export type ClaudeAnswer = { ok: true; text: string } | { ok: false; failure: ClaudeFailure };
export type AnswerSchema = Parameters<typeof jsonSchemaOutputFormat>[0];

export const hasClaudeKey = () => Boolean(env.ANTHROPIC_API_KEY);

/** Error codes on a 429 that mean the account can't pay, not that it's going too fast. */
const SPEND_CODES = ['enforced_spend_limit_reached', 'contract_spend_limit_reached'];

function failureOf(error: InstanceType<typeof Anthropic.APIError>): ClaudeFailure {
	if (error.status === 402 || SPEND_CODES.includes(error.errorCode ?? '')) return 'no_credits';
	// No status means no response: a dropped connection, a timeout, or the deadline.
	if (!error.status || error.status >= 500 || [408, 409, 429].includes(error.status)) return 'unavailable';
	return 'refused';
}

export async function askClaude(prompt: string, schema: AnswerSchema): Promise<ClaudeAnswer> {
	const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
	try {
		const message = await client.messages.create(
			{
				model: MODEL,
				max_tokens: 8000,
				// The helper moves the limits the API refuses (minimum, maximum, maxItems) into descriptions.
				output_config: { effort: 'low', format: jsonSchemaOutputFormat(schema) },
				messages: [{ role: 'user', content: prompt }]
			},
			{ timeout: TRY_MS, maxRetries: 1, signal: AbortSignal.timeout(DEADLINE_MS) }
		);
		const text = message.content.findLast((block) => block.type === 'text')?.text;
		if (message.stop_reason === 'end_turn' && text) return { ok: true, text };
		console.error(`Claude gave no usable answer: stop_reason ${message.stop_reason}, ${message._request_id}`);
		return { ok: false, failure: 'bad_answer' };
	} catch (error) {
		if (!(error instanceof Anthropic.APIError)) throw error;
		console.error(`Claude request failed: ${error.status ?? 'no response'} ${error.errorCode ?? error.type ?? error.name}, ${error.requestID}: ${error.message}`);
		return { ok: false, failure: failureOf(error) };
	}
}
