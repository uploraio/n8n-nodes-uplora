import assert from 'node:assert/strict';
import test from 'node:test';
import { ACCOUNTS, dist } from './standins.mjs';

const { addresses, day, filled, lines, list, number, text, time } = dist('Uplora/helpers/values.js');
const { pick } = dist('Uplora/helpers/accounts.js');
const { takenOff, targetsFor, wordsFor } = dist('Uplora/helpers/draft.js');
const { cut } = dist('Uplora/helpers/files.js');

test('a list can be a list, words with commas or lines, or JSON from an agent', () => {
	assert.deepEqual(list(['a', ' b ', '']), ['a', 'b']);
	assert.deepEqual(list('a, b\nc,'), ['a', 'b', 'c']);
	assert.deepEqual(list('["a","b, c"]'), ['a', 'b, c']);
	assert.deepEqual(list('[a, b]'), ['[a', 'b]']);
	assert.deepEqual(list(7), ['7']);
	assert.deepEqual([list(null), list(undefined), list('  '), list([null])], [[], [], [], []]);
});

test('a web address keeps its own commas', () => {
	assert.deepEqual(addresses('https://a.test/x,w_300.jpg, https://b.test/y.jpg\nhttps://c.test/z.jpg'), [
		'https://a.test/x,w_300.jpg',
		'https://b.test/y.jpg',
		'https://c.test/z.jpg',
	]);
});

test('sentences are one on each line, and keep their commas then', () => {
	assert.deepEqual(lines('Yes, please\nNo'), ['Yes, please', 'No']);
	assert.deepEqual(lines('Tea, Coffee'), ['Tea', 'Coffee']);
});

test('a time goes on as it was meant', () => {
	assert.equal(time('2026-12-26T10:00:00'), '2026-12-26T10:00:00');
	assert.equal(time({ toISO: () => '2026-12-26T10:00:00.000+05:45' }), '2026-12-26T10:00:00.000+05:45');
	assert.equal(time(new Date(0)), '1970-01-01T00:00:00.000Z');
	assert.equal(time(1798279200), '2026-12-26T10:00:00.000Z');
	assert.equal(time(1798279200000), '2026-12-26T10:00:00.000Z');
	assert.equal(time(''), '');
	assert.equal(day('2026-12-26T10:00:00'), '2026-12-26');
});

test('a spreadsheet makes numbers of words and words of numbers', () => {
	assert.deepEqual([text(1984), text('1984'), text(''), text(undefined)], ['1984', '1984', '', undefined]);
	assert.deepEqual([number('5'), number(' 5 '), number(5), number(''), number('soon')], [5, 5, 5, '', 'soon']);
	assert.deepEqual(wordsFor({ firstComment: 2027, commentDelay: '5', followup: 7, followupLikes: '100', poll: { poll: { answers: '1\n2', question: 3, days: '7' } } }), {
		first_comment: '2027',
		comment_delay: 5,
		followup: '7',
		followup_likes: 100,
		poll: { answers: ['1', '2'], question: '3', days: 7 },
	});
	assert.deepEqual(targetsFor({ youtube: { settings: { title: 1984, category: 22 } } }, [{ id: 'yt-1', platform: 'youtube' }]), [
		{ account_id: 'yt-1', options: { title: '1984', youtube: { category: '22' } } },
	]);
});

test('no and 0 are answers, and an empty field is not', () => {
	assert.deepEqual(filled({ a: '', b: null, c: undefined, d: [], e: {}, f: { g: '' }, h: false, i: 0, j: ['x'], k: { l: 1, m: '' } }), {
		h: false,
		i: 0,
		j: ['x'],
		k: { l: 1 },
	});
});

test('an account is found by its id, group, handle, name, or platform when it is the only one there', () => {
	const ids = (...wanted) => pick(wanted, ACCOUNTS).chosen.map((a) => a.id);
	assert.deepEqual(ids('x-1', 'ig-1'), ['x-1', 'ig-1']);
	assert.deepEqual(ids('group:Cafe', 'ig-1'), ['ig-1', 'yt-1']);
	assert.deepEqual(ids('mayafilms'), ['yt-1']);
	assert.deepEqual(ids('X: @maya'), ['x-1']);
	assert.deepEqual(ids('YouTube'), ['yt-1']);
	assert.deepEqual(ids('maya writes'), ['wp-1']);
});

test('an account that could be two, or none, is asked about rather than guessed', () => {
	assert.equal(pick(['@maya'], ACCOUNTS).why, '"@maya" could be X: @maya or TikTok: @maya');
	assert.equal(pick(['x'], ACCOUNTS).why, '"x" could be X: @maya or X: @sunhouse');
	assert.equal(pick(['@nobody'], ACCOUNTS).why, 'Uplora has no account "@nobody"');
	assert.equal(pick(['group:Old'], ACCOUNTS).why, 'There is no account in the group "Old" in Uplora');
	assert.deepEqual(pick(['x-1', '@nobody'], ACCOUNTS).chosen, []);
});

test("platform settings go where the API has them, for that platform's accounts alone", () => {
	const platforms = {
		youtube: { title: 'Bread', caption: '', kids: false, settings: { privacy: 'private', playlists: ['PL1'], tags: 'bread, oven', notify: false, firstComment: 'Hi' } },
		tiktok: { privacy: 'SELF_ONLY', caption: 'Short words', settings: { brandPartner: true } },
		pinterest: { board: '12', title: '', caption: '', link: '' },
		x: { caption: '', settings: {} },
	};
	assert.deepEqual(targetsFor(platforms, ACCOUNTS), [
		{
			account_id: 'yt-1',
			first_comment: 'Hi',
			options: { title: 'Bread', privacy: 'private', youtube: { kids: false, playlists: ['PL1'], tags: ['bread', 'oven'], notify: false } },
		},
		{ account_id: 'tt-1', caption: 'Short words', options: { tiktok: { privacy: 'SELF_ONLY', brand_partner: true, disclose: true } } },
	]);
});

test('names of settings in two words, days and numbers are written as the API has them', () => {
	const at = (platform, settings) => targetsFor({ [platform]: { settings } }, [{ id: 'a', platform }])[0].options;
	assert.deepEqual(at('gbp', { type: 'offer', start: '2027-01-02T00:00:00', end: '2027-01-09T00:00:00', title: 'Sale', link: 'https://a.test' }), {
		title: 'Sale',
		link: 'https://a.test',
		gbp: { type: 'offer', start: '2027-01-02', end: '2027-01-09' },
	});
	assert.deepEqual(at('wordpress', { categories: ['3', '4'] }), { wordpress: { categories: [3, 4] } });
	assert.deepEqual(at('threads', { replyControl: 'followers_only' }), { threads: { reply_control: 'followers_only' } });
	assert.deepEqual(at('instagram', { audioName: 'Rain', collaborators: 'maya, sunhouse', shape: '4:5', format: 'reel' }), {
		shape: '4:5',
		format: 'reel',
		instagram: { audio_name: 'Rain', collaborators: ['maya', 'sunhouse'] },
	});
});

test('only what somebody filled in goes with the caption', () => {
	assert.deepEqual(wordsFor({}), {});
	assert.deepEqual(wordsFor({ firstComment: 'Hi', commentDelay: 0, markdown: false, poll: { poll: { answers: 'Tea\nCoffee', question: '', days: 3 } } }), {
		markdown: false,
		first_comment: 'Hi',
		comment_delay: 0,
		poll: { answers: ['Tea', 'Coffee'], days: 3 },
	});
	assert.deepEqual(takenOff({ firstComment: '', followup: '', poll: {} }), { first_comment: '', followup: '', poll: null });
	assert.deepEqual(takenOff({ firstComment: 'Hi' }), {});
});

test('a file is cut into parts of one size, however its bytes come', async () => {
	const whole = 'abcdefghijklmnopqrstuvwxyz';
	for (const size of [1, 4, 5, 26, 100]) {
		for (const chunk of [1, 3, 4, 7, 26]) {
			const chunks = [];
			for (let i = 0; i < whole.length; i += chunk) chunks.push(Buffer.from(whole.slice(i, i + chunk)));
			const parts = [];
			for await (const p of cut(chunks, size)) parts.push(p.toString());
			assert.equal(parts.join(''), whole);
			assert.ok(parts.slice(0, -1).every((p) => p.length === size), `${size} by ${chunk}`);
			assert.equal(parts.length, Math.ceil(whole.length / size));
		}
	}
});

test('a yes or a no from a spreadsheet is read as one, and a title that says Yes stays a title', () => {
	const settings = { title: 'Yes', kids: 'No', settings: { notify: 'TRUE', paid: 'false' } };
	assert.deepEqual(targetsFor({ youtube: settings }, [{ id: 'yt-1', platform: 'youtube' }]), [
		{ account_id: 'yt-1', options: { title: 'Yes', youtube: { kids: false, notify: true, paid: false } } },
	]);
});
