import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { ACCOUNTS, answer, dist, execute, linkTo, run, uplora, skipWaits } from './standins.mjs';

const { Uplora } = dist('Uplora/Uplora.node.js');
const { UploraTrigger } = dist('UploraTrigger/UploraTrigger.node.js');
const pkg = createRequire(import.meta.url)('../package.json');
const here = (path) => new URL(`../${path}`, import.meta.url);
const node = new Uplora();
const { properties } = node.description;

/** Every field of the form, with the ones inside it. */
function* everyField(fields, path = []) {
	for (const f of fields) {
		yield [f, path];
		if (f.type === 'collection') yield* everyField(f.options, [...path, f.name]);
		if (f.type === 'fixedCollection') for (const group of f.options) yield* everyField(group.values, [...path, f.name, group.name]);
	}
}

const resources = properties.find((p) => p.name === 'resource').options.map((o) => o.value);
const operationsOf = (resource) => properties.find((p) => p.name === 'operation' && p.displayOptions.show.resource.includes(resource)).options;
const shows = (f, resource, operation) => {
	const show = f.displayOptions?.show ?? {};
	return (!show.resource || show.resource.includes(resource)) && (!show.operation || show.operation.includes(operation));
};

test('every operation in the form is one the node can do', async (t) => {
	skipWaits(t);
	for (const resource of resources) {
		for (const { value } of operationsOf(resource)) {
			// With nothing else filled in it may ask for something, but never says it doesn't know the operation.
			const fields = Object.fromEntries(properties.filter((p) => shows(p, resource, value)).map((p) => [p.name, p.default]));
			await execute(uplora(), { ...fields, resource, operation: value }).catch((e) => assert.doesNotMatch(e.message, /not in this version|undefined|is not a function/, `${resource} ${value}: ${e.message}`));
		}
	}
	await assert.rejects(execute(uplora(), { resource: 'post', operation: 'dance' }), /not in this version/);
});

test('an operation has each field once, whatever else is chosen', () => {
	for (const resource of resources) {
		for (const { value } of operationsOf(resource)) {
			const fields = properties.filter((p) => shows(p, resource, value));
			for (const name of new Set(fields.map((f) => f.name))) {
				const same = fields.filter((f) => f.name === name);
				if (same.length === 1) continue;
				const when = same.map((f) => JSON.stringify(Object.entries(f.displayOptions.show).filter(([k]) => !['resource', 'operation'].includes(k))));
				assert.ok(new Set(when).size === same.length && !when.includes('[]'), `${name} shows twice in ${resource} ${value}`);
			}
		}
	}
});

test('a field that waits for another one waits for one that is there, with an answer it can have', () => {
	for (const f of properties) {
		for (const [name, values] of Object.entries(f.displayOptions?.show ?? {})) {
			const others = properties.filter((p) => p.name === name);
			assert.ok(others.length, `${f.name} waits for ${name}`);
			const possible = others.flatMap((o) => (o.type === 'boolean' ? [true, false] : (o.options ?? []).map((x) => x.value)));
			for (const v of values) assert.ok(possible.includes(v), `${f.name} waits for ${name} to be ${v}`);
		}
	}
});

test('a menu that is asked from Uplora is one the node has', () => {
	const every = [...everyField(properties), ...everyField(new UploraTrigger().description.properties)];
	for (const [f] of every) {
		const load = f.typeOptions?.loadOptionsMethod;
		if (load) assert.equal(typeof node.methods.loadOptions[load], 'function', load);
		for (const mode of f.modes ?? []) if (mode.type === 'list') assert.equal(typeof node.methods.listSearch[mode.typeOptions.searchListMethod], 'function');
	}
	assert.deepEqual(Object.keys(new UploraTrigger().methods.loadOptions), ['getAccounts']);
});

test('a platform setting shows empty until somebody fills it in, so a change sends nothing by itself', () => {
	const { options } = properties.find((p) => p.name === 'platformSettings');
	for (const platform of options) {
		for (const f of platform.values) {
			const empty = f.type === 'collection' ? JSON.stringify(f.default) === '{}' : f.default === '';
			assert.ok(empty, `${platform.name}.${f.name} starts as ${JSON.stringify(f.default)}`);
		}
	}
});

test("a post's address is read to its id, and another address is not taken", () => {
	const { modes } = properties.find((p) => p.name === 'postId');
	const url = modes.find((m) => m.name === 'url');
	const id = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
	const inBrowser = `https://uplora.io/app/posts/${id}`;
	// n8n takes a pattern with one group and no other. It holds the whole field against the one that says whether it's right.
	const valid = new RegExp(`^${url.validation[0].properties.regex}$`);
	for (const address of [inBrowser, linkTo(id)]) {
		assert.deepEqual([...new RegExp(url.extractValue.regex).exec(address)].slice(1), [id], address);
		assert.ok(valid.test(address), address);
	}
	assert.equal(new RegExp(url.extractValue.regex).exec(`${inBrowser}?tab=insights`)[1], id);
	const others = [inBrowser.replace('.', 'x'), 'https://uplora.io/app/posts/', id, linkTo(id).replace('posts', 'ideas'), linkTo(id).replace(/ws=[^&]+&/, ''), linkTo(id).replace('uplora.io', 'example.com')];
	for (const no of others) assert.ok(!valid.test(no), no);
	assert.ok(new RegExp(modes.find((m) => m.name === 'id').validation[0].properties.regex).test(id));
});

/* ---------------- menus ---------------- */

const menu = (name, api, fields = {}) => node.methods.loadOptions[name].call(run(api, fields).ctx);

test('the menu of accounts names each one, says what is wrong with it, and has the groups after them', async () => {
	const options = await menu('getAccounts', uplora());
	assert.deepEqual(options.map((o) => o.name), [
		'Instagram: @sunhouse',
		'TikTok: @maya',
		'WordPress: Maya writes',
		'X: @maya',
		'X: @sunhouse',
		'YouTube: @mayafilms',
		'Group: Cafe',
		'Group: Films',
	]);
	assert.equal(options[4].description, 'Has to be connected again in Uplora');
	assert.equal(options[6].value, 'group:Cafe');
	assert.match(options[6].description, /^2 accounts now/);
	assert.match(options[7].description, /^1 account now/);
});

test("a platform's menu is for the chosen account, and says whose it is when there are more", async () => {
	const two = [...ACCOUNTS, { id: 'pin-1', platform: 'pinterest', platform_name: 'Pinterest', handle: '@mayafilms', name: 'Maya', status: 'active', groups: [] }, { id: 'pin-2', platform: 'pinterest', platform_name: 'Pinterest', handle: '@second', name: 'Second', status: 'active', groups: [] }];
	const on = {
		'GET /accounts': () => answer({ accounts: two }),
		'GET /accounts/:id/boards': ({ id }) => answer({ boards: [{ id: `b-${id}`, name: 'Ovens', secret: false }] }),
	};
	assert.deepEqual(await menu('getBoards', uplora({ on }), { accounts: ['pin-2', 'x-1'] }), [{ name: 'Ovens', value: 'b-pin-2' }]);
	const all = await menu('getBoards', uplora({ on }), { accounts: '={{ $json.accounts }}' });
	assert.deepEqual(all, [
		{ name: 'Ovens (@mayafilms)', value: 'b-pin-1' },
		{ name: 'Ovens (@second)', value: 'b-pin-2' },
	]);
});

test('the list of posts has only the ones the operation is for', async () => {
	const rows = [{ id: 'p1', status: 'scheduled', caption: 'Fresh  bread\nevery day, from the oven around the corner, before noon', scheduled_at: '2026-12-26T10:00:00Z', updated_at: '2026-12-24T10:00:00Z' }];
	const api = uplora({ on: { 'GET /posts': () => answer({ posts: rows, has_more: true, next_cursor: 'c2' }) } });
	const list = await node.methods.listSearch.searchPosts.call(run(api, { operation: 'reschedule' }).ctx, 'bread', 'c1');
	assert.deepEqual(api.calls[0].qs, { limit: 50, search: 'bread', status: 'scheduled', cursor: 'c1' });
	assert.deepEqual(list, {
		results: [{ name: 'Fresh bread every day, from the oven around the corner,… (Scheduled, 2026-12-26)', value: 'p1', url: linkTo('p1') }],
		paginationToken: 'c2',
	});
});

/* ---------------- the package ---------------- */

test('the package lists what is in it', () => {
	for (const path of [...pkg.n8n.nodes, ...pkg.n8n.credentials]) assert.ok(existsSync(here(path)), path);
	for (const [file, name] of [
		['Uplora/Uplora', node.description.name],
		['UploraTrigger/UploraTrigger', new UploraTrigger().description.name],
	]) {
		const codex = JSON.parse(readFileSync(here(`dist/nodes/${file}.node.json`)));
		assert.equal(codex.node, `${pkg.name}.${name}`);
	}
	for (const icon of ['uplora.svg', 'uplora.dark.svg']) assert.ok(existsSync(here(`dist/icons/${icon}`)));
	assert.equal(pkg.dependencies, undefined, 'n8n takes no node with dependencies');
});
