/*
 * Stand-ins for what the node needs around it: n8n itself, and Uplora's API. The API here only does what these tests ask
 * about. That the node's calls fit the real one is checked where the API's code is, in Uplora's own repository.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const dist = (path) => require(`../dist/nodes/${path}`);

/** Waiting takes no time here. The seconds are written down, and the clock goes on by them. */
export function skipWaits(t) {
	const waits = [];
	let ahead = 0;
	const { setTimeout: later } = globalThis;
	const now = Date.now;
	globalThis.setTimeout = (fn, ms = 0, ...rest) => {
		waits.push(ms / 1000);
		ahead += ms;
		return later(fn, 0, ...rest);
	};
	Date.now = () => now() + ahead;
	t.after(() => Object.assign(globalThis, { setTimeout: later }) && Object.assign(Date, { now }));
	return waits;
}

export const ACCOUNTS = [
	{ id: 'ig-1', platform: 'instagram', platform_name: 'Instagram', handle: '@sunhouse', name: 'Sun House', status: 'active', groups: ['Cafe'] },
	{ id: 'yt-1', platform: 'youtube', platform_name: 'YouTube', handle: '@mayafilms', name: 'Maya Films', status: 'active', groups: ['Cafe', 'Films'] },
	{ id: 'x-1', platform: 'x', platform_name: 'X', handle: '@maya', name: 'Maya', status: 'active', groups: [] },
	{ id: 'x-2', platform: 'x', platform_name: 'X', handle: '@sunhouse', name: 'Sun House', status: 'needs_login', groups: [] },
	{ id: 'tt-1', platform: 'tiktok', platform_name: 'TikTok', handle: '@maya', name: 'Maya', status: 'active', groups: [] },
	{ id: 'wp-1', platform: 'wordpress', platform_name: 'WordPress', handle: null, name: 'Maya writes', status: 'active', groups: [] },
];

const refusal = (statusCode, code, message, headers = {}) => ({ statusCode, headers, body: { error: { code, message } } });
const answer = (body, statusCode = 200) => ({ statusCode, headers: {}, body });

const WORKSPACE = 'cbba800d-1f2e-4b6a-9d3c-5e7f8a9b0c1d';
/** Where Uplora says a post opens. */
export const linkTo = (post) => `https://uplora.io/app/go?ws=${WORKSPACE}&to=/app/posts/${post}`;

/** Uplora, as far as these tests need it. `on` puts something else in the place of a call. */
export function uplora({ notReady = {}, on = {} } = {}) {
	const posts = new Map();
	const files = [];
	const keys = new Map();
	const calls = [];
	const full = (p) => ({ ...p, author: 'Maya', open_in_uplora: linkTo(p.id) });
	const makePost = (body) => {
		const id = `post-${posts.size + 1}`;
		const targets = (body.accounts ?? []).map((a) => ({ account_id: a, platform: ACCOUNTS.find((x) => x.id === a).platform }));
		posts.set(id, { id, status: 'draft', caption: body.caption ?? '', scheduled_at: null, targets, delivery: [], sent: body });
		return posts.get(id);
	};
	const left = (ids) =>
		ids.filter((a) => notReady[a]).map((a) => ({ account_id: a, platform: ACCOUNTS.find((x) => x.id === a).platform, reason: notReady[a], field: null, how: null }));

	const routes = {
		'GET /me': () => answer({ workspace: { id: WORKSPACE } }),
		'GET /accounts': () => answer({ accounts: ACCOUNTS, groups: [] }),
		'POST /check': ({ body }) => {
			const ids = body.accounts ?? posts.get(body.post_id).targets.map((x) => x.account_id);
			const accounts = ids.map((a) => ({
				account_id: a,
				platform: ACCOUNTS.find((x) => x.id === a).platform,
				ready: !notReady[a],
				reason: notReady[a] ?? null,
				issues: notReady[a] ? [{ level: 'block', field: notReady[a].includes('kids') ? 'options.youtube.kids' : 'media_ids' }] : [],
			}));
			return answer({ ready: accounts.length > 0 && accounts.every((a) => a.ready), accounts });
		},
		'POST /posts': ({ body }) => answer(full(makePost(body)), 201),
		'GET /posts/:id': ({ id }) => (posts.has(id) ? answer(full(posts.get(id))) : refusal(404, 'not_found', "That post isn't here.")),
		'PATCH /posts/:id': ({ id, body }) => answer(full(Object.assign(posts.get(id), { sent: body }, 'caption' in body ? { caption: body.caption } : {}))),
		'DELETE /posts/:id': ({ id }) => (posts.delete(id) ? answer({ deleted: true, id }) : refusal(404, 'not_found', "That post isn't here.")),
		'POST /posts/:id/schedule': ({ id, body }) => {
			const post = posts.get(id);
			const off = left(post.targets.map((x) => x.account_id));
			if (off.length === post.targets.length) return refusal(409, 'incomplete', 'No account is ready.');
			const ready = post.targets.filter((x) => !notReady[x.account_id]);
			Object.assign(post, {
				status: body.at === 'now' ? 'publishing' : 'scheduled',
				scheduled_at: body.at === 'now' ? null : body.at,
				delivery: ready.map((x) => ({ target_id: `t-${x.account_id}`, account_id: x.account_id, platform: x.platform, status: 'pending', url: null, error: null })),
			});
			return answer({ status: post.status, at: body.at, at_local: 'Friday 25 December at 10:00', left_out: off, post: full(post) });
		},
		'POST /posts/:id/review': ({ id }) => answer(full(Object.assign(posts.get(id), { status: 'in_review' }))),
		'POST /posts/:id/retry': ({ body }) => answer({ retrying: body.target_id ? 1 : 2 }),
		'POST /media/import': ({ body }) => {
			files.push({ id: `file-${files.length + 1}`, name: body.name ?? body.url, ...body });
			return answer(files.at(-1), 201);
		},
		'POST /uploads': ({ body }) => answer({ id: 'up-1', ...body, stored: false, part_size: 4, part_count: Math.ceil(body.size_bytes / 4), parts_done: [], part_urls: { 1: 'https://files.test/1' } }),
		'POST /uploads/:id/parts': ({ body }) => answer({ part_urls: Object.fromEntries(body.parts.map((n) => [n, `https://files.test/${n}`])) }),
		'POST /uploads/:id/complete': ({ body }) => {
			files.push({ id: `file-${files.length + 1}`, ...body });
			return answer(files.at(-1));
		},
		...on,
	};

	/** What n8n's own HTTP helper does with a call: it gives the answer back whatever its status. */
	const send = async (request) => {
		const path = request.url.replace('https://uplora.io/api/v1', '');
		const key = request.headers['Idempotency-Key'];
		calls.push({ method: request.method, path, body: request.body, qs: request.qs, key });
		const parts = path.split('/');
		const name = Object.keys(routes).find((r) => {
			const [method, where] = r.split(' ');
			const w = where.split('/');
			return method === request.method && w.length === parts.length && w.every((p, i) => p.startsWith(':') || p === parts[i]);
		});
		if (!name) throw new Error(`No stand-in for ${request.method} ${path}`);
		// The same key again gets the first answer, like the real one, and is refused with other words in it.
		if (key && keys.has(key)) {
			const before = keys.get(key);
			if (before.body !== JSON.stringify(request.body)) return refusal(422, 'idempotency_key_reused', 'This key was used for another call.');
			return structuredClone(before.answer);
		}
		const given = structuredClone(await routes[name]({ id: parts[2], body: request.body, qs: request.qs, calls }));
		if (key && given.statusCode < 300) keys.set(key, { body: JSON.stringify(request.body), answer: given });
		return structuredClone(given);
	};
	return { posts, files, calls, send, made: (path) => calls.filter((c) => c.method === 'POST' && c.path === path).length };
}

export { answer, refusal };

/** One run of the node in n8n: its items, what's in the form for each, and what's kept with the execution between tries. */
export function run(api, fields, { items = [{ json: {} }], goOn = false, context = {}, execution = '71', round = 0, agent = false, streams = {} } = {}) {
	const each = Array.isArray(fields) ? fields : items.map(() => fields);
	const hints = [];
	const put = [];
	const ctx = {
		getInputData: () => items,
		getNodeParameter: (name, i, fallback) => (name in each[i] ? each[i][name] : fallback),
		getCurrentNodeParameter: (name) => each[0][name],
		getNode: () => ({ id: 'node-1', name: 'Uplora', type: 'n8n-nodes-uplora.uplora', typeVersion: 1, parameters: {} }),
		getWorkflow: () => ({ id: 'flow-1' }),
		getExecutionId: () => execution,
		getInstanceId: () => 'instance-1',
		getWorkflowDataProxy: () => ({ $runIndex: round }),
		getContext: () => context,
		isToolExecution: () => agent,
		continueOnFail: () => goOn,
		addExecutionHints: (hint) => hints.push(hint),
		helpers: {
			httpRequestWithAuthentication: async (type, request) => {
				if (type !== 'uploraApi') throw new Error(`An unknown credential: ${type}`);
				return api.send(request);
			},
			httpRequest: async (request) => {
				put.push({ url: request.url, bytes: request.body?.toString(), headers: request.headers });
				return { statusCode: 200, headers: {}, body: '' };
			},
			assertBinaryData: (i, name) => {
				if (!items[i].binary?.[name]) throw new Error(`This operation expects the node's input data to contain a binary file '${name}'`);
				return items[i].binary[name];
			},
			getBinaryMetadata: async (id) => ({ fileSize: streams[id].join('').length }),
			getBinaryStream: async (id) => (async function* () { for (const s of streams[id]) yield Buffer.from(s); })(),
		},
	};
	return { ctx, hints, put, context };
}

/** Runs the node once and gives what came out, with the notes over it. */
export async function execute(api, fields, options, { Uplora } = dist('Uplora/Uplora.node.js')) {
	const r = run(api, fields, options);
	const [out] = await new Uplora().execute.call(r.ctx);
	return { ...r, out };
}

/** The form of Create, with nothing filled in. */
export const CREATE = {
	resource: 'post',
	operation: 'create',
	accounts: [],
	caption: '',
	filesFrom: 'none',
	when: 'draft',
	platformSettings: {},
	additionalFields: {},
	simplify: true,
};
