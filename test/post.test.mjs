import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { answer, CREATE, execute, refusal, skipWaits, uplora } from './standins.mjs';

const { NodeApiError } = createRequire(import.meta.url)('n8n-workflow');

const paths = (api) => api.calls.map((c) => `${c.method} ${c.path}`);

test('a draft is the words, the files and the accounts, and nothing goes out', async () => {
	const api = uplora();
	const { out } = await execute(api, {
		...CREATE,
		accounts: ['ig-1', 'yt-1'],
		caption: 'Fresh bread',
		filesFrom: 'web',
		fileUrls: 'https://a.test/1.jpg\nhttps://a.test/2.jpg',
		additionalFields: { altText: 'A loaf\nAn oven', firstComment: 'Come by' },
		platformSettings: { youtube: { title: 'Bread', caption: '', kids: false, settings: {} } },
	});
	assert.deepEqual(paths(api), ['GET /accounts', 'POST /media/import', 'POST /media/import', 'POST /posts']);
	assert.deepEqual(api.posts.get('post-1').sent, {
		caption: 'Fresh bread',
		first_comment: 'Come by',
		media_ids: ['file-1', 'file-2'],
		accounts: ['ig-1', 'yt-1'],
		targets: [{ account_id: 'yt-1', options: { title: 'Bread', youtube: { kids: false } } }],
	});
	assert.deepEqual(api.files.map((f) => f.alt_text), ['A loaf', 'An oven']);
	assert.equal(out.length, 1);
	assert.equal(out[0].json.status, 'draft');
	assert.equal(out[0].json.open_in_uplora, 'https://uplora.io/app/posts/post-1');
	assert.deepEqual(out[0].pairedItem, { item: 0 });
});

test('a post is looked at before it is made, then made and given its time', async () => {
	const api = uplora();
	const { out, hints } = await execute(api, { ...CREATE, accounts: ['x-1'], caption: 'Hello', when: 'time', time: '2026-12-26T10:00:00' });
	assert.deepEqual(paths(api), ['GET /accounts', 'POST /check', 'POST /posts', 'POST /posts/post-1/schedule']);
	assert.deepEqual(api.calls.at(-1).body, { at: '2026-12-26T10:00:00' });
	assert.equal(out[0].json.status, 'scheduled');
	assert.equal(out[0].json.at_local, 'Friday 25 December at 10:00');
	assert.deepEqual(out[0].json.left_out, []);
	assert.deepEqual(hints, []);
});

test('when no account is ready it stops with every reason, and leaves no draft behind', async () => {
	const api = uplora({ notReady: { 'ig-1': 'Add a photo or a video.', 'yt-1': 'YouTube asks whether every video is made for kids' } });
	await assert.rejects(execute(api, { ...CREATE, accounts: ['ig-1', 'yt-1'], caption: 'Hello', when: 'now' }), (e) => {
		assert.equal(e.message, "This post isn't ready to go out");
		assert.equal(
			e.description,
			'Instagram @sunhouse: Add a photo or a video. YouTube @mayafilms: YouTube asks whether every video is made for kids. What only one platform asks for is under Platform Settings.',
		);
		assert.equal(e.context.itemIndex, 0);
		return true;
	});
	assert.equal(api.posts.size, 0);
});

test('an account that is not ready is left out with a note, or stops it all when somebody asked for that', async () => {
	const fields = { ...CREATE, accounts: ['ig-1', 'x-1'], caption: 'Hello there', when: 'next' };
	const api = uplora({ notReady: { 'ig-1': 'Add a photo or a video.' } });
	const { out, hints } = await execute(api, fields);
	assert.equal(out[0].json.left_out[0].account_id, 'ig-1');
	assert.deepEqual(hints.map((h) => h.message), ['"Hello there" left out an account. Instagram @sunhouse: Add a photo or a video.']);

	const strict = uplora({ notReady: { 'ig-1': 'Add a photo or a video.' } });
	await assert.rejects(execute(strict, { ...fields, additionalFields: { notReady: 'stop' } }), /because an account isn't ready/);
	assert.equal(strict.posts.size, 0);
});

test('a post that goes out needs an account and a time, and a draft needs neither', async () => {
	await assert.rejects(execute(uplora(), { ...CREATE, caption: 'Hi', when: 'now' }), /Choose at least one account/);
	await assert.rejects(execute(uplora(), { ...CREATE, caption: 'Hi', accounts: ['x-1'], when: 'time', time: '' }), /Pick a time for the post/);
	for (const fields of [{ when: 'time', time: 'tomorrow at noon' }, { when: 'time', time: '2026-12-28' }, { when: 'review', suggestedTime: 'soon' }]) {
		const api = uplora();
		await assert.rejects(execute(api, { ...CREATE, caption: 'Hi', accounts: ['x-1'], ...fields }), /is not a date with a time/);
		assert.equal(api.posts.size, 0);
	}
	const sheet = uplora();
	await execute(sheet, { ...CREATE, caption: 'Hi', accounts: ['x-1'], when: 'time', time: '2026-12-28 18:00' });
	assert.equal([...sheet.posts.values()][0].status, 'scheduled');
	await assert.rejects(execute(uplora(), { ...CREATE, caption: 'Hi', accounts: ['@nobody'] }), /Uplora has no account "@nobody"/);
	const api = uplora();
	await execute(api, { ...CREATE, caption: 'Hi' });
	assert.deepEqual(api.posts.get('post-1').sent, { caption: 'Hi', accounts: [] });
});

test('a post sent for review can say when it would like to go out', async () => {
	const api = uplora();
	const { out } = await execute(api, { ...CREATE, accounts: ['x-1'], caption: 'Hi', when: 'review', suggestedTime: '2026-12-26T10:00:00' });
	assert.deepEqual(api.calls.at(-1), { method: 'POST', path: '/posts/post-1/review', body: { suggested_at: '2026-12-26T10:00:00' }, qs: undefined, key: undefined });
	assert.equal(out[0].json.status, 'in_review');
});

/* ---------------- twice ---------------- */

test('a second try of the step goes on where the first one stopped, and makes nothing twice', async () => {
	const api = uplora();
	const { send } = api;
	let refused = false;
	api.send = async (request) => {
		if (refused || !request.url.endsWith('/schedule')) return await send(request);
		refused = true;
		return refusal(422, 'refused', "That time isn't open.");
	};
	const fields = { ...CREATE, accounts: ['x-1'], caption: 'Hello', filesFrom: 'web', fileUrls: 'https://a.test/1.jpg', when: 'next' };
	const context = {};
	await assert.rejects(execute(api, fields, { context }), (e) => {
		assert.equal(e.message, "That time isn't open.");
		assert.equal(e.description, 'The post is saved as a draft: https://uplora.io/app/posts/post-1');
		return true;
	});
	const { out } = await execute(api, fields, { context });
	assert.equal(out[0].json.status, 'scheduled');
	assert.equal(api.posts.size, 1);
	assert.equal(api.files.length, 1);
	assert.equal(api.made('/posts'), 1);
});

test('a caption that points to something that is not there leaves a note, and one that is a number is words', async () => {
	const api = uplora();
	const fields = [{ ...CREATE, caption: undefined }, { ...CREATE, caption: '' }, { ...CREATE, caption: 1984 }];
	const { out, hints } = await execute(api, fields, { items: [{ json: {} }, { json: {} }, { json: {} }] });
	assert.deepEqual(out.map((r) => r.json.caption), ['', '', '1984']);
	assert.deepEqual(hints.map((h) => h.message), ['This post has no words, because what Caption points to is not there']);
});

test('when only the first item was refused, n8n starts over with all of them, and the others stay out once', async () => {
	const items = [{ json: {} }, { json: {} }, { json: {} }];
	const say = (caption, accounts) => ({ ...CREATE, caption, accounts, when: 'now' });
	const notReady = { 'ig-1': 'Add a photo or a video.' };
	const api = uplora({ notReady });
	const context = {};
	const fields = [say('One', ['ig-1']), say('Two', ['x-1']), say('Three', ['yt-1'])];
	const first = await execute(api, fields, { items, context, goOn: true });
	assert.deepEqual(first.out[0].json, { error: "This post isn't ready to go out. Instagram @sunhouse: Add a photo or a video." });
	assert.deepEqual(first.out.map((r) => r.pairedItem.item), [0, 1, 2]);

	delete notReady['ig-1'];
	const second = await execute(api, fields, { items, context, goOn: true });
	assert.deepEqual(second.out.map((r) => r.json.caption), ['One', 'Two', 'Three']);
	assert.deepEqual([...api.posts.values()].map((p) => p.caption).sort(), ['One', 'Three', 'Two']);
	assert.equal(api.calls.filter((c) => c.path.endsWith('/schedule')).length, 3);
	assert.deepEqual(second.out[1].json, first.out[1].json);
});

test('an answer that got lost on its way is asked for again with the same key, so there is still one post', async (t) => {
	const waits = skipWaits(t);
	const api = uplora();
	const send = api.send;
	const lost = new Set();
	api.send = async (request) => {
		const given = await send(request);
		const what = `${request.method} ${request.url}`;
		if (request.method === 'POST' && !lost.has(what)) {
			lost.add(what);
			throw new Error('socket hang up');
		}
		return given;
	};
	const { out } = await execute(api, { ...CREATE, accounts: ['x-1'], caption: 'Hello', when: 'now' });
	assert.equal(out[0].json.status, 'publishing');
	assert.equal(api.posts.size, 1);
	const keys = api.calls.filter((c) => c.path === '/posts').map((c) => c.key);
	assert.equal(keys.length, 2);
	assert.equal(keys[0], keys[1]);
	assert.match(keys[0], /^[0-9a-f]{64}$/);
	assert.ok(waits.length);
});

test('when every answer gets lost, it does not say the post is still a draft, but where to look', async (t) => {
	skipWaits(t);
	const api = uplora();
	const send = api.send;
	api.send = async (request) => {
		const given = await send(request);
		// As n8n gives a broken connection on: in its own words, with the plain ones kept.
		if (request.url.endsWith('/schedule')) throw new NodeApiError({ name: 'Uplora' }, Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }));
		return given;
	};
	await assert.rejects(execute(api, { ...CREATE, accounts: ['x-1'], caption: 'Hello', when: 'next' }), (e) => {
		assert.equal(e.message, 'Uplora could not be reached');
		assert.equal(e.description, 'This may have worked all the same, so look in Uplora before you run it again. (read ECONNRESET) The post: https://uplora.io/app/posts/post-1');
		return true;
	});
	assert.equal([...api.posts.values()][0].status, 'scheduled');
});

test('each item, round, step and execution has a key of its own', async () => {
	const seen = new Set();
	const make = async (options, fields = CREATE) => {
		const api = uplora();
		await execute(api, { ...fields, caption: 'Same words' }, options);
		for (const c of api.calls) if (c.key) seen.add(c.key);
	};
	await make({ items: [{ json: {} }, { json: {} }] });
	await make({ round: 1 });
	await make({ execution: '72' });
	assert.equal(seen.size, 4);
});

test('an execution started again from the list keeps its keys, and what it already did', async () => {
	const api = uplora();
	const context = {};
	const fields = { ...CREATE, caption: 'Hello' };
	await execute(api, fields, { context, execution: '71' });
	await execute(api, fields, { context, execution: '72' });
	assert.equal(api.posts.size, 1);
	assert.equal(api.made('/posts'), 1);
});

test("an agent that asks for the same thing twice gets the same post, and another post for other words", async () => {
	const api = uplora();
	const ask = (caption, round) => execute(api, { ...CREATE, caption, accounts: '["yt-1"]' }, { agent: true, round });
	await ask('Hello', 0);
	await ask('Hello', 1);
	assert.equal(api.posts.size, 1);
	await ask('Good evening', 2);
	assert.equal(api.posts.size, 2);
});

/* ---------------- waiting ---------------- */

test('a call that came too soon waits as long as Uplora says, and one that was turned down does not', async (t) => {
	const waits = skipWaits(t);
	let tooSoon = 2;
	const api = uplora({
		on: { 'GET /posts/:id': () => (tooSoon-- > 0 ? refusal(429, 'rate_limited', 'Too many calls.', { 'retry-after': '30' }) : answer({ id: 'p', status: 'draft', caption: '', targets: [], delivery: [] })) },
	});
	await execute(api, { resource: 'post', operation: 'get', postId: 'p' });
	assert.equal(waits.reduce((a, b) => a + b, 0), 60);
	assert.ok(waits.every((w) => w <= 2), 'in short steps, so a stopped workflow stops');

	waits.length = 0;
	const no = uplora({ on: { 'GET /posts/:id': () => refusal(404, 'not_found', "That post isn't here.") } });
	await assert.rejects(execute(no, { resource: 'post', operation: 'get', postId: 'p' }), (e) => e.message === "That post isn't here." && e.httpCode === '404');
	assert.equal(waits.length, 0);
});

test('it does not wait for ever', async (t) => {
	const waits = skipWaits(t);
	const api = uplora({ on: { 'GET /posts/:id': () => refusal(429, 'rate_limited', 'Too many calls.', { 'retry-after': '400' }) } });
	await assert.rejects(execute(api, { resource: 'post', operation: 'get', postId: 'p' }), /Too many calls/);
	assert.equal(waits.reduce((a, b) => a + b, 0), 400);
});

test('something that could be made twice is not sent again when Uplora breaks part way', async (t) => {
	skipWaits(t);
	const api = uplora({ on: { 'POST /posts/:id/retry': () => refusal(500, 'server_error', 'Something broke at Uplora.') } });
	await assert.rejects(execute(api, { resource: 'post', operation: 'retry', postId: 'p', accounts: [] }), /Something broke at Uplora/);
	assert.equal(api.made('/posts/p/retry'), 1);

	const reading = uplora({ on: { 'GET /posts/:id': () => ({ statusCode: 502, headers: {}, body: '<html>Bad gateway</html>' }) } });
	await assert.rejects(execute(reading, { resource: 'post', operation: 'get', postId: 'p' }), /Uplora is not answering right now \(HTTP 502\)/);
	assert.equal(reading.calls.length, 4);
});

test('a post can be followed until it is live, with its links', async (t) => {
	skipWaits(t);
	let looks = 0;
	const api = uplora();
	const send = api.send;
	api.send = async (request) => {
		if (request.method === 'GET' && request.url.includes('/posts/') && ++looks === 3) {
			for (const d of api.posts.get('post-1').delivery) Object.assign(d, { status: 'published', url: `https://x.test/${d.account_id}` });
			api.posts.get('post-1').status = 'published';
		}
		return send(request);
	};
	const { out, hints } = await execute(api, { ...CREATE, accounts: ['x-1'], caption: 'Hello', when: 'now', additionalFields: { waitMinutes: 5 } });
	assert.equal(out[0].json.status, 'published');
	assert.equal(out[0].json.accounts[0].url, 'https://x.test/x-1');
	assert.deepEqual(hints, []);
});

test('following says who it did not work on, and stops when it worked on nobody', async (t) => {
	skipWaits(t);
	const failing = (which) => {
		const api = uplora();
		const send = api.send;
		api.send = async (request) => {
			if (request.method === 'GET' && request.url.includes('/posts/')) {
				for (const d of api.posts.get('post-1').delivery) Object.assign(d, which.includes(d.account_id) ? { status: 'failed', error: 'X said no' } : { status: 'published', url: 'https://x.test/1' });
			}
			return send(request);
		};
		return api;
	};
	const fields = { ...CREATE, accounts: ['x-1', 'yt-1'], caption: 'Hello', when: 'now', additionalFields: { waitMinutes: 1 } };
	const { hints } = await execute(failing(['x-1']), fields);
	assert.deepEqual(hints.map((h) => h.message), ['"Hello" is not out everywhere. X @maya: X said no.']);
	await assert.rejects(execute(failing(['x-1', 'yt-1']), fields), (e) => {
		assert.equal(e.message, 'The post did not go out');
		assert.equal(e.description, 'X @maya: X said no. YouTube @mayafilms: X said no. It is in Uplora: https://uplora.io/app/posts/post-1');
		return true;
	});
});

test('a second try of a post that worked nowhere sends that same post again', async (t) => {
	skipWaits(t);
	const api = uplora();
	const { send } = api;
	let works = false;
	api.send = async (request) => {
		const post = api.posts.get('post-1');
		if (request.method === 'GET' && request.url.includes('/posts/') && post.status !== 'draft') {
			post.status = works ? 'published' : 'failed';
			for (const d of post.delivery) Object.assign(d, works ? { status: 'published', url: 'https://x.test/1', error: null } : { status: 'failed', error: 'X said no' });
		}
		if (request.url.endsWith('/retry')) works = true;
		return await send(request);
	};
	const fields = { ...CREATE, accounts: ['x-1'], caption: 'Hello', when: 'now', additionalFields: { waitMinutes: 1 } };
	const context = {};
	await assert.rejects(execute(api, fields, { context }), /The post did not go out/);
	const { out } = await execute(api, fields, { context });
	assert.equal(out[0].json.status, 'published');
	assert.equal(api.made('/posts'), 1);
	assert.equal(api.made('/posts/post-1/retry'), 1);
});

test('a post that takes longer than the wait goes on by itself, with a note', async (t) => {
	skipWaits(t);
	const { out, hints } = await execute(uplora(), { ...CREATE, accounts: ['x-1'], caption: 'Hello', when: 'now', additionalFields: { waitMinutes: 2 } });
	assert.equal(out[0].json.status, 'publishing');
	assert.deepEqual(hints.map((h) => h.message), ['"Hello" was still on its way after 2 minutes']);
});

/* ---------------- files ---------------- */

test('a file of this workflow goes up a part at a time, and its links do not get the key', async () => {
	const api = uplora();
	const items = [{ json: {}, binary: { data: { id: 'fs:1', data: '', mimeType: 'video/mp4', fileName: 'oven.mp4' }, second: { data: Buffer.from('tiny').toString('base64'), mimeType: 'image/heic', fileName: 'a.heic' } } }];
	const { put } = await execute(api, { ...CREATE, caption: 'Hi', filesFrom: 'binary', binaryFields: '', additionalFields: { altText: 'An oven' } }, { items, streams: { 'fs:1': ['0123', '45', '6789', 'ab'] } });
	assert.deepEqual(put.map((p) => p.bytes), ['0123', '4567', '89ab', 'tiny']);
	assert.ok(put.every((p) => !('Authorization' in p.headers)));
	assert.equal(put[0].headers['Content-Type'], 'video/mp4');
	const starts = api.calls.filter((c) => c.path === '/uploads').map((c) => c.body);
	assert.deepEqual(starts, [
		{ name: 'oven.mp4', size_bytes: 12, mime: 'video/mp4' },
		{ name: 'a.heic', size_bytes: 4 },
	]);
	assert.deepEqual(api.posts.get('post-1').sent.media_ids, ['file-1', 'file-2']);
	assert.equal(api.files[0].alt_text, 'An oven');
});

test('a step that gave no file is told so', async () => {
	await assert.rejects(execute(uplora(), { ...CREATE, filesFrom: 'binary', binaryFields: '' }), /The step before gave no file/);
	await assert.rejects(execute(uplora(), { ...CREATE, filesFrom: 'binary', binaryFields: 'data' }), /binary file 'data'/);
	await assert.rejects(execute(uplora(), { ...CREATE, filesFrom: 'web', fileUrls: '' }), /There is no web address/);
});

/* ---------------- a saved post ---------------- */

test('a change sends only what was changed, and an empty field takes something off', async () => {
	const api = uplora();
	await execute(api, { ...CREATE, caption: 'Old', accounts: ['yt-1', 'x-1'] });
	const change = (updateFields, platformSettings = {}) => execute(api, { resource: 'post', operation: 'update', postId: 'post-1', updateFields, platformSettings, simplify: true });
	await change({ caption: '', firstComment: '', fileIds: [] });
	assert.deepEqual(api.posts.get('post-1').sent, { caption: '', media_ids: [], first_comment: '' });
	await change({}, { youtube: { title: 'New title', caption: '', kids: '', settings: {} } });
	assert.deepEqual(api.posts.get('post-1').sent, { targets: [{ account_id: 'yt-1', options: { title: 'New title' } }] });
	await change({ accounts: ['x-1'] }, { x: { caption: 'Short' } });
	assert.deepEqual(api.posts.get('post-1').sent, { accounts: ['x-1'], targets: [{ account_id: 'x-1', caption: 'Short' }] });
	await assert.rejects(change({}), /There is nothing to change/);
});

test('a retry can be for one account, and only where it did not go out', async () => {
	const api = uplora();
	await execute(api, { ...CREATE, caption: 'Hi', accounts: ['yt-1', 'x-1'], when: 'now' });
	api.posts.get('post-1').delivery[0].status = 'failed';
	const retry = (accounts) => execute(api, { resource: 'post', operation: 'retry', postId: 'post-1', accounts });
	const { out } = await retry(['yt-1']);
	assert.deepEqual(api.calls.at(-1).body, { target_id: 't-yt-1' });
	assert.deepEqual(out[0].json, { id: 'post-1', retrying: 1 });
	await assert.rejects(retry(['x-1']), /There is nothing to retry/);
	await retry([]);
	assert.deepEqual(api.calls.at(-1).body, {});
});

test('changing a live post says where it did not work, and stops when it worked nowhere', async () => {
	const results = (...ok) => ({
		on: {
			'POST /posts/:id/edit-live': () =>
				answer({
					results: ['x-1', 'yt-1'].map((a, i) => ({ account_id: a, platform: i ? 'youtube' : 'x', ok: ok[i], error: ok[i] ? null : "This platform doesn't allow it" })),
					post: { id: 'p', status: 'published', caption: 'New', targets: [], delivery: [] },
				}),
		},
	});
	const fields = { resource: 'post', operation: 'editLive', postId: 'p', caption: 'New', options: { title: '' }, simplify: true };
	const api = uplora(results(true, false));
	const { hints, out } = await execute(api, fields);
	assert.deepEqual(api.calls[0].body, { caption: 'New' });
	assert.deepEqual(hints.map((h) => h.message), ["This did not work on every account. YouTube @mayafilms: This platform doesn't allow it."]);
	assert.equal(out[0].json.results.length, 2);
	await assert.rejects(execute(uplora(results(false, false)), fields), /The live post was not changed/);
});

test('deleting a live post asks where, unless it is everywhere', async () => {
	const api = uplora({ on: { 'POST /posts/:id/delete-live': () => answer({ results: [], post: { id: 'p', targets: [], delivery: [] } }) } });
	const fields = { resource: 'post', operation: 'deleteLive', postId: 'p', deleteFrom: 'chosen', accounts: [] };
	await assert.rejects(execute(api, fields), /Choose the accounts to delete it from/);
	assert.equal(api.calls.length, 0);
	await execute(api, { ...fields, deleteFrom: 'all' });
	assert.deepEqual(api.calls.at(-1).body, { accounts: 'all' });
});

test('a list comes a page at a time, and stops at the limit', async () => {
	const rows = Array.from({ length: 450 }, (_, i) => ({ id: `p${i}` }));
	const on = {
		'GET /posts': ({ qs }) => {
			const from = Number(qs.cursor ?? 0);
			const posts = rows.slice(from, from + qs.limit);
			return answer({ posts, has_more: from + qs.limit < rows.length, next_cursor: String(from + qs.limit) });
		},
	};
	const fields = { resource: 'post', operation: 'getAll', returnAll: true, filters: { status: ['draft', 'failed'], accounts: ['@mayafilms'], search: '' } };
	const all = uplora({ on });
	assert.equal((await execute(all, fields)).out.length, 450);
	assert.deepEqual(all.calls[1].qs, { status: 'draft,failed', accounts: 'yt-1', limit: 200 });
	const some = uplora({ on });
	assert.equal((await execute(some, { ...fields, returnAll: false, limit: 210 })).out.length, 210);
	assert.deepEqual(some.calls.slice(1).map((c) => c.qs.limit), [200, 10]);
});

test('an id is put in an address as it is, and nothing else', async () => {
	const api = uplora({ on: { 'GET /posts/:id': ({ id }) => answer({ id, targets: [], delivery: [] }) } });
	await execute(api, { resource: 'post', operation: 'get', postId: ' ../me?x=1 ' });
	assert.equal(api.calls[0].path, '/posts/..%2Fme%3Fx%3D1');
	await assert.rejects(execute(api, { resource: 'post', operation: 'get', postId: '' }), /Say which one it is about/);
});
