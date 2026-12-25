import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { answer, dist, refusal, uplora } from './standins.mjs';

const { UploraTrigger } = dist('UploraTrigger/UploraTrigger.node.js');
const { fromUplora } = dist('UploraTrigger/signature.js');
const hooks = new UploraTrigger().webhookMethods.default;

const HERE = 'https://n8n.example.com/webhook/1/webhook';
const sign = (body, secret, t = '1766600000') => createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');

/** Uplora's side of the webhooks, and the node's own memory. */
function setup({ webhooks = [], kept = {}, url = HERE, events = ['post.published'], accounts = [] } = {}) {
	const list = [...webhooks];
	const api = uplora({
		on: {
			'GET /webhooks': () => answer({ webhooks: list }),
			'POST /webhooks': ({ body }) => {
				list.push({ id: `hook-${list.length + 1}`, accounts: null, ...body });
				return answer({ ...list.at(-1), secret: `whsec_${list.length}` }, 201);
			},
			'DELETE /webhooks/:id': ({ id }) => {
				const at = list.findIndex((w) => w.id === id);
				if (at < 0) return refusal(404, 'not_found', "That webhook isn't here.");
				list.splice(at, 1);
				return answer({ deleted: true, id });
			},
		},
	});
	const fields = { events, accounts };
	const hook = {
		getNodeWebhookUrl: () => url,
		getWorkflowStaticData: () => kept,
		getNodeParameter: (name, fallback) => fields[name] ?? fallback,
		getNode: () => ({ id: 'n', name: 'Uplora Trigger', type: 'n8n-nodes-uplora.uploraTrigger', typeVersion: 1, parameters: {} }),
		helpers: { httpRequestWithAuthentication: (_type, request) => api.send(request) },
	};
	return { list, api, kept, hook, fields };
}

test('switching the workflow on adds one webhook and keeps its secret, and switching it off takes it away', async () => {
	const { list, kept, hook } = setup({ accounts: ['ig-1'] });
	assert.equal(await hooks.checkExists.call(hook), false);
	assert.equal(await hooks.create.call(hook), true);
	assert.deepEqual(list, [{ id: 'hook-1', url: HERE, events: ['post.published'], accounts: ['ig-1'] }]);
	assert.deepEqual(kept, { id: 'hook-1', secret: 'whsec_1' });
	assert.equal(await hooks.checkExists.call(hook), true, 'n8n starting again keeps it');
	assert.equal(await hooks.delete.call(hook), true);
	assert.deepEqual([list, kept], [[], {}]);
});

test('with no account chosen it hears about every one, also one connected later', async () => {
	const { api, hook } = setup();
	await hooks.create.call(hook);
	assert.deepEqual(api.calls.at(-1).body, { url: HERE, events: ['post.published'] });
});

test('a webhook for other events, or one whose secret is gone, gives its place to a new one', async () => {
	const old = { id: 'hook-9', url: HERE, events: ['post.failed'], accounts: null };
	for (const [webhook, kept] of [
		[old, { id: 'hook-9', secret: 's' }],
		[{ ...old, events: ['post.published'] }, {}],
		[{ ...old, events: ['post.published'], accounts: ['ig-1'] }, { id: 'hook-9', secret: 's' }],
	]) {
		const { list, hook } = setup({ webhooks: [webhook, { ...old, id: 'other', url: 'https://else.example.com' }], kept });
		assert.equal(await hooks.checkExists.call(hook), false);
		assert.deepEqual(list.map((w) => w.id), ['other'], "somebody else's webhook stays");
	}
});

test('one that somebody already deleted in Uplora is gone all the same, and another refusal is said', async () => {
	const { hook, kept } = setup({ kept: { id: 'hook-9', secret: 's' } });
	assert.equal(await hooks.delete.call(hook), true);
	assert.deepEqual(kept, {});

	const off = setup({ kept: { id: 'hook-9', secret: 's' } });
	off.hook.helpers.httpRequestWithAuthentication = async () => refusal(401, 'key_off', 'This key was switched off.');
	await assert.rejects(hooks.delete.call(off.hook), /This key was switched off/);
});

test('an n8n nobody can reach from outside is told what to do', async () => {
	const { api, hook } = setup({ url: 'http://localhost:5678/webhook/1/webhook' });
	await assert.rejects(hooks.create.call(hook), (e) => {
		assert.match(e.message, /public https address/);
		assert.match(e.description, /WEBHOOK_URL/);
		return true;
	});
	assert.equal(api.calls.length, 0);
});

/** A message as it arrives at n8n, with what the node answers. */
async function arrive(kept, message, { secret = 's', signature, bytes = JSON.stringify(message) } = {}) {
	const said = {};
	const response = { status: (code) => Object.assign(said, { code }) && response, send: (text) => Object.assign(said, { text }) && response };
	const given = await new UploraTrigger().webhook.call({
		getWorkflowStaticData: () => kept,
		getRequestObject: () => ({ rawBody: Buffer.from(bytes) }),
		getResponseObject: () => response,
		getHeaderData: () => ({ 'uplora-signature': signature ?? `t=1766600000,v1=${sign(bytes, secret)}` }),
		getBodyData: () => message,
		helpers: { returnJsonArray: (json) => [{ json }] },
	});
	return { ...given, said };
}

const published = { id: 'evt_1', type: 'post.published', created_at: '2026-12-25T10:00:00.000Z', workspace_id: 'w', data: { post_id: 'p', url: 'https://x.test/1' } };

test('a message starts the workflow with what it says, and the same one sent again does not', async () => {
	const kept = { id: 'hook-1', secret: 's' };
	assert.deepEqual((await arrive(kept, published)).workflowData, [[{ json: published }]]);
	const again = await arrive(kept, published);
	assert.equal(again.workflowData, undefined);
	assert.equal(again.webhookResponse, 'OK');
	assert.ok((await arrive(kept, { ...published, id: 'evt_2' })).workflowData);
});

test('two that arrive at the same moment, each with its own copy of the memory, are both remembered', async () => {
	const [one, two] = ['evt_a', 'evt_b'].map((id) => ({ ...published, id }));
	assert.ok((await arrive({ secret: 's' }, one)).workflowData);
	assert.ok((await arrive({ secret: 's' }, two)).workflowData);
	// n8n kept the memory of the second one only.
	assert.equal((await arrive({ secret: 's', seen: ['evt_b'] }, one)).workflowData, undefined);
});

test('a message that is not signed by Uplora is turned away', async () => {
	for (const how of [{ secret: 'other' }, { signature: '' }, { signature: 'v1=00' }, { signature: `t=1,v1=${sign(JSON.stringify(published), 's')}` }]) {
		const kept = { secret: 's' };
		const { said, noWebhookResponse, workflowData } = await arrive(kept, published, how);
		assert.equal(said.code, 401);
		assert.equal(noWebhookResponse, true);
		assert.equal(workflowData, undefined);
		assert.equal(kept.seen, undefined);
	}
});

test('a test message from Uplora is answered and starts nothing', async () => {
	const given = await arrive({ secret: 's' }, { ...published, type: 'ping' });
	assert.deepEqual([given.webhookResponse, given.workflowData], ['OK', undefined]);
});

test('only the last messages are remembered', async () => {
	const kept = { secret: 's' };
	for (let i = 0; i < 120; i++) await arrive(kept, { ...published, id: `many_${i}` });
	assert.equal(kept.seen.length, 50);
	assert.equal(kept.seen[0], 'many_119');
});

test('for a day after a secret was changed, either of the two is right', () => {
	const body = '{"a":"é"}';
	const two = `t=5,v1=${sign(body, 'new', '5')},v1=${sign(body, 'old', '5')}`;
	assert.ok(fromUplora(two, Buffer.from(body), 'old'));
	assert.ok(fromUplora(two, Buffer.from(body), 'new'));
	assert.ok(!fromUplora(two, Buffer.from(body), 'none'));
	assert.ok(!fromUplora(two, Buffer.from(`${body} `), 'new'));
	assert.ok(!fromUplora(two, Buffer.from(body), ''));
	assert.ok(!fromUplora(undefined, Buffer.from(body), 'new'));
	assert.ok(!fromUplora(two, undefined, 'new'));
});
