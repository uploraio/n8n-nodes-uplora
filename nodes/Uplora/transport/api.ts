import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, sleep } from 'n8n-workflow';

export const API = 'https://uplora.io/api/v1';

export type Caller = IExecuteFunctions | ILoadOptionsFunctions | IHookFunctions;

export type Asked = {
	body?: IDataObject;
	qs?: IDataObject;
	/** The same for every try of one call, so one sent again after its answer got lost makes nothing twice. */
	once?: string;
	/** Doing it twice is the same as doing it once, so it may be sent again after a broken connection. Reading and changing are. */
	safe?: boolean;
	itemIndex?: number;
};

type Answer = { statusCode: number; headers: IDataObject; body: unknown };

/** How often a call that didn't get through is sent before it's given up. */
const TRIES = 4;

/** What to do about a refusal, where Uplora's own words don't say it for somebody who is in n8n. */
const NEXT_STEP: Record<string, string> = {
	no_key: 'Open the credential of this node and paste your key from Uplora, under AI agents and API.',
	bad_key: 'Open the credential of this node and paste the whole key again. It starts with upl_.',
	key_off: 'Make a new key in Uplora, under AI agents and API, and paste it in the credential of this node.',
	access: 'What a key may do is chosen when it is made, in Uplora, under AI agents and API.',
	idempotency_key_reused:
		'An earlier try of this step reached Uplora with other words or another time in it. A field that is different on every try, like {{ $now }}, does that. Look in Uplora before you run it again.',
};

/** What a refusal says. An answer that isn't Uplora's own, from something in between, has no words to pass on. */
export function readRefusal(status: number, body: unknown): { code: string; message: string } {
	const said = (body as { error?: { code?: unknown; message?: unknown } } | null)?.error;
	if (typeof said?.message === 'string') return { code: String(said.code ?? ''), message: said.message };
	return { code: '', message: `Uplora is not answering right now (HTTP ${status})` };
}

/**
 * How many seconds until a call may be sent again, or null when it shouldn't be. One that came too soon, or while its first
 * try still ran, did nothing yet and is always safe to repeat. When Uplora broke part way, only a call that can't make
 * something twice is.
 */
export function secondsToWait(status: number, headers: IDataObject, safe: boolean, tries: number, longest: number): number | null {
	const asked = Number(headers['retry-after']);
	const wait = Number.isFinite(asked) && asked > 0 ? asked : 2 ** (tries - 1);
	if (wait > longest) return null;
	if (status === 429 || (status === 409 && headers['retry-after'] !== undefined)) return wait;
	return status >= 500 && safe && tries < TRIES ? wait : null;
}

/**
 * The longest a call waits when it's told to. A workflow with hundreds of posts waits out Uplora's ten minutes rather than
 * stop half way. Somebody looking at an opening menu, or switching a workflow on, doesn't.
 */
const patience = (caller: Caller) => ('getInputData' in caller ? 600 : 10);

/** Waits, in short steps, so a workflow that's stopped meanwhile doesn't go on in the background. */
export async function pause(caller: Caller, seconds: number): Promise<void> {
	for (let left = seconds; left > 0; left -= 2) {
		if ('getExecutionCancelSignal' in caller && caller.getExecutionCancelSignal()?.aborted) return;
		await sleep(Math.min(left, 2) * 1000);
	}
}

/** One call to Uplora's API, with the key from the credential. Waits and tries again where that's safe. */
export async function uplora<T = IDataObject>(
	caller: Caller,
	method: IHttpRequestMethods,
	path: string,
	{ body, qs, once, safe = method === 'GET' || method === 'PATCH' || !!once, itemIndex }: Asked = {},
): Promise<T> {
	const request: IHttpRequestOptions = {
		method,
		url: `${API}${path}`,
		headers: { Accept: 'application/json', ...(once ? { 'Idempotency-Key': once } : {}) },
		...(body ? { body } : {}),
		...(qs ? { qs } : {}),
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	};
	let left = patience(caller);
	for (let tries = 1; ; tries++) {
		let answer: Answer;
		try {
			// A copy each time: n8n writes the key's header into the request it's given.
			const sent = { ...request, headers: { ...request.headers } };
			answer = (await caller.helpers.httpRequestWithAuthentication.call(caller, 'uploraApi', sent)) as Answer;
		} catch (error) {
			if (safe && tries < TRIES) {
				await pause(caller, 2 ** (tries - 1));
				continue;
			}
			// n8n keeps the words of a refusal it made itself, and those say to go ahead and send it again. The first ones it keeps are the plain ones.
			const why = (error as NodeApiError).messages?.[0] ?? (error as Error).message;
			throw new NodeApiError(caller.getNode(), { message: why }, {
				message: 'Uplora could not be reached',
				description: `${method === 'GET' ? 'Check that this n8n can open https://uplora.io, then run the step again.' : 'This may have worked all the same, so look in Uplora before you run it again.'} (${why})`,
				itemIndex,
			});
		}
		if (answer.statusCode < 400) return answer.body as T;
		const wait = secondsToWait(answer.statusCode, answer.headers, safe, tries, left);
		if (wait === null) {
			const { code, message } = readRefusal(answer.statusCode, answer.body);
			throw new NodeApiError(caller.getNode(), (answer.body ?? {}) as JsonObject, {
				message,
				description: NEXT_STEP[code],
				httpCode: String(answer.statusCode),
				itemIndex,
			});
		}
		left -= wait;
		await pause(caller, wait);
	}
}

/** The rows of a list that comes a page at a time, up to `most` of them. */
export async function pages(
	caller: Caller,
	path: string,
	rows: string,
	{ qs = {}, most = Infinity, itemIndex }: { qs?: IDataObject; most?: number; itemIndex?: number } = {},
): Promise<IDataObject[]> {
	const all: IDataObject[] = [];
	let cursor: unknown = null;
	do {
		const limit = Math.min(200, most - all.length);
		const page = await uplora(caller, 'GET', path, { qs: { ...qs, limit, ...(cursor ? { cursor } : {}) } as IDataObject, itemIndex });
		all.push(...(page[rows] as IDataObject[]));
		cursor = page.has_more ? page.next_cursor : null;
	} while (cursor && all.length < most);
	return all;
}
