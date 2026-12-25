import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { dist } from './standins.mjs';

/* The README and the example workflows, held against the nodes, so neither names something that isn't there. */

const { Uplora } = dist('Uplora/Uplora.node.js');
const { UploraTrigger } = dist('UploraTrigger/UploraTrigger.node.js');
const page = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const { properties } = new Uplora().description;
const events = new UploraTrigger().description.properties.find((p) => p.name === 'events').options;
const resources = properties.find((p) => p.name === 'resource').options;
const operationsOf = (resource) => properties.filter((p) => p.name === 'operation' && p.displayOptions.show.resource.includes(resource)).flatMap((p) => p.options);
const row = (first) => page.split('\n').find((l) => l.startsWith(`| **${first}** |`)) ?? '';

test('the README lists every operation of every resource, and every event', () => {
	for (const r of resources) {
		const said = row(r.name).split('|')[2].replace(/ \([^)]*\)/g, '').trim().split(', ');
		assert.deepEqual(said, operationsOf(r.value).map((o) => o.name), r.name);
	}
	for (const e of events) assert.ok(row(e.name), e.name);
	assert.ok(page.includes(`${resources.flatMap((r) => operationsOf(r.value)).length} operations`));
});

/* Several operations have a field of the same name, each with its own default, so the one of this operation counts. */
const here = (p, { resource, operation }) => {
	const { resource: r, operation: o } = p.displayOptions?.show ?? {};
	return (!r || r.includes(resource)) && (!o || o.includes(operation));
};
const shown = (p, parameters) =>
	Object.entries(p.displayOptions?.show ?? {}).every(([name, values]) => {
		const value = parameters[name] ?? properties.find((x) => x.name === name && here(x, parameters))?.default;
		return (typeof value === 'string' && value.startsWith('=')) || values.includes(value);
	});

const files = readdirSync(new URL('../examples/', import.meta.url));

test('every example is in the README', () => {
	assert.ok(files.length);
	for (const f of files) assert.ok(page.includes(`(examples/${f})`), f);
});

for (const f of files) {
	const flow = JSON.parse(readFileSync(new URL(`../examples/${f}`, import.meta.url), 'utf8'));

	test(`${f} uses fields the nodes have, and holds nobody's key or accounts`, () => {
		const names = flow.nodes.map((n) => n.name);
		assert.equal(new Set(names).size, names.length);
		for (const [from, ways] of Object.entries(flow.connections)) {
			assert.ok(names.includes(from), from);
			for (const to of Object.values(ways).flat(2)) assert.ok(names.includes(to.node), to.node);
		}
		const ours = flow.nodes.filter((n) => n.type.startsWith('n8n-nodes-uplora.'));
		assert.ok(ours.length);
		assert.ok(flow.nodes.every((n) => !n.credentials));
		for (const n of ours) {
			if (n.type.endsWith('Trigger')) {
				for (const e of n.parameters.events) assert.ok(events.some((x) => x.value === e), e);
				continue;
			}
			const { resource = 'post', operation = 'create', ...fields } = n.parameters;
			assert.ok(operationsOf(resource).some((o) => o.value === operation), `${resource}.${operation}`);
			for (const [name, value] of Object.entries(fields)) {
				const field = properties.find((p) => p.name === name && shown(p, { resource, operation, ...fields }));
				assert.ok(field, `${n.name}: ${name}`);
				if (field.type === 'collection') for (const inside of Object.keys(value)) assert.ok(field.options.some((o) => o.name === inside), `${n.name}: ${name}.${inside}`);
				if (field.type === 'options' && !String(value).startsWith('=')) assert.ok(field.options.some((o) => o.value === value), `${n.name}: ${name} ${value}`);
			}
			if ('accounts' in fields) assert.ok(typeof fields.accounts === 'string' || !fields.accounts.length);
		}
	});
}
