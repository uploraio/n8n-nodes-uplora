import type { IDataObject } from 'n8n-workflow';
import { takenOff, targetsFor, wordsFor } from '../../helpers/draft';
import { filesFor } from '../../helpers/files';
import { given, goOn, mustBeReady, reasons, send, withDraft } from '../../helpers/post';
import type { Turn } from '../../helpers/turn';
import { filled, list, short, text, time } from '../../helpers/values';
import { pages } from '../../transport/api';
import type { Operations } from '../types';

export { fields } from './fields';

type Target = { account_id: string | null; platform: string };
type Result = Target & { ok: boolean; error: string | null };

/** The time in a field, or nothing. One that nobody can read is refused here, before anything is made. */
function timeIn(turn: Turn, name: string): string {
	const at = time(turn.field(name, ''));
	if (at && !/^\d{4}-\d{1,2}-\d{1,2}(T|\s+)\d{1,2}:\d{2}/i.test(at)) {
		turn.stop(`"${short(at, 40)}" is not a date with a time`, 'Write it like 2026-12-28 18:00. That is on the clock of your workspace in Uplora.');
	}
	return at;
}

const atOf = (turn: Turn, when: string): string => {
	if (when !== 'time') return when;
	const at = timeIn(turn, 'time');
	if (!at) turn.stop('Pick a time for the post', 'The field Time is empty.');
	return at;
};

const toReview = (turn: Turn, id: string, suggested: string): Promise<IDataObject> =>
	turn.call('POST', `/posts/${id}/review`, { body: suggested ? { suggested_at: suggested } : {} });

async function create(turn: Turn): Promise<IDataObject> {
	const when = turn.field<string>('when');
	const more = turn.field<IDataObject>('additionalFields', {});
	const goesOut = when !== 'draft' && when !== 'review';
	const at = goesOut ? atOf(turn, when) : '';
	const suggested = when === 'review' ? timeIn(turn, 'suggestedTime') : '';
	const minutes = when === 'now' ? Number(more.waitMinutes ?? 0) : 0;

	// A try before this one may have made the draft already, or even sent it, and only its answer was lost.
	const made = turn.kept.post ? await turn.call('GET', `/posts/${turn.kept.post}`) : null;
	if (made && made.status !== 'draft') return given(turn, await goOn(turn, made, minutes));

	const accounts = await turn.accounts(turn.field('accounts', []));
	if (goesOut && !accounts.length) turn.stop('Choose at least one account', 'The post has nowhere to go. To write it now and choose later, set When to Save as Draft.');

	const caption = turn.field<unknown>('caption', '');
	// An expression with a wrong name in it gives nothing at all, and n8n doesn't say so.
	if (caption === undefined || caption === null) turn.note('This post has no words, because what Caption points to is not there', 'no words', '{count} posts have no words, because what Caption points to is not there');
	const files = await filesFor(turn, more.altText);
	const targets = targetsFor(turn.field('platformSettings', {}), accounts);
	const body: IDataObject = {
		caption: (text(caption) ?? '') as string,
		...wordsFor(more),
		...(files.length ? { media_ids: files } : {}),
		accounts: accounts.map((a) => a.id),
		...(targets.length ? { targets } : {}),
	};
	if (goesOut) await mustBeReady(turn, body, more.notReady === 'stop');

	const post = await (made ? turn.call('PATCH', `/posts/${turn.kept.post}`, { body }) : turn.call('POST', '/posts', { body, once: 'create' }));
	const id = String(post.id);
	turn.kept.post = id;
	turn.kept.link = post.open_in_uplora as string;
	if (when === 'draft') return given(turn, post);
	if (when === 'review') return given(turn, await withDraft(turn, id, toReview(turn, id, suggested)));
	const sent = await send(turn, id, at, minutes);
	return given(turn, sent.post, sent.more);
}

async function schedule(turn: Turn): Promise<IDataObject> {
	const id = turn.id('postId');
	const when = turn.field<string>('when');
	const at = atOf(turn, when);
	const options = turn.field<IDataObject>('options', {});
	if (options.notReady === 'stop') await mustBeReady(turn, { post_id: id }, true);
	const sent = await send(turn, id, at, when === 'now' ? Number(options.waitMinutes ?? 0) : 0);
	return given(turn, sent.post, sent.more);
}

async function reschedule(turn: Turn): Promise<IDataObject> {
	const moved = await turn.call('POST', `/posts/${turn.id('postId')}/reschedule`, { body: { at: atOf(turn, 'time') } });
	return given(turn, moved.post as IDataObject, { at_local: moved.at_local });
}

async function update(turn: Turn): Promise<IDataObject> {
	const path = `/posts/${turn.id('postId')}`;
	const change = turn.field<IDataObject>('updateFields', {});
	const settings = turn.field<IDataObject>('platformSettings', {});
	const accounts = 'accounts' in change ? await turn.accounts(change.accounts) : null;
	// Settings go by account, so without a new list they're for the accounts the post has.
	const on = accounts ?? (Object.keys(settings).length ? ((await turn.call('GET', path)).targets as Target[]).flatMap((t) => (t.account_id ? [{ id: t.account_id, platform: t.platform }] : [])) : []);
	const targets = targetsFor(settings, on);
	const body: IDataObject = {
		...('caption' in change ? { caption: text(change.caption) as string } : {}),
		...('fileIds' in change ? { media_ids: list(change.fileIds) } : {}),
		...wordsFor(change),
		...takenOff(change),
		...(accounts ? { accounts: accounts.map((a) => a.id) } : {}),
		...(targets.length ? { targets } : {}),
	};
	if (!Object.keys(body).length) turn.stop('There is nothing to change', 'Add a field under Update Fields or Platform Settings.');
	return given(turn, await turn.call('PATCH', path, { body }));
}

/** Sends a post again where it didn't go out: everywhere, or on the chosen accounts alone. */
async function retry(turn: Turn): Promise<IDataObject> {
	const path = `/posts/${turn.id('postId')}`;
	const only = await turn.accounts(turn.field('accounts', []));
	let retrying = 0;
	if (only.length) {
		const { delivery } = await turn.call<{ delivery: (Target & { target_id: string; status: string })[] }>('GET', path);
		const failed = delivery.filter((d) => d.status === 'failed' && only.some((a) => a.id === d.account_id));
		if (!failed.length) turn.stop('There is nothing to retry', 'The post did go out on the accounts you chose, or is still on its way there.');
		for (const d of failed) retrying += Number((await turn.call('POST', `${path}/retry`, { body: { target_id: d.target_id } })).retrying);
	} else retrying = Number((await turn.call('POST', `${path}/retry`, { body: {} })).retrying);
	return { id: turn.id('postId'), retrying };
}

/** What changing or deleting a live post did on each account. One can work while another doesn't. */
async function onLive(turn: Turn, call: 'edit-live' | 'delete-live', body: IDataObject, nothing: string): Promise<IDataObject> {
	const { results, post } = await turn.call<{ results: Result[]; post: IDataObject }>('POST', `/posts/${turn.id('postId')}/${call}`, { body });
	const off = results.filter((r) => !r.ok);
	if (off.length) {
		const why = await reasons(turn, off.map((r) => ({ ...r, reason: r.error })));
		if (off.length === results.length) turn.stop(nothing, why);
		turn.note(`This did not work on every account. ${why}`, call, '{count} posts did not change on every account');
	}
	return given(turn, post, { results: results as unknown as IDataObject[] });
}

async function editLive(turn: Turn): Promise<IDataObject> {
	const options = turn.field<IDataObject>('options', {});
	const accounts = await turn.accounts(options.accounts);
	const body = {
		caption: text(turn.field('caption')) as string,
		...filled({ title: text(options.title), markdown: options.markdown }),
		...(accounts.length ? { accounts: accounts.map((a) => a.id) } : {}),
	};
	return await onLive(turn, 'edit-live', body, 'The live post was not changed');
}

async function deleteLive(turn: Turn): Promise<IDataObject> {
	const everywhere = turn.field('deleteFrom') === 'all';
	const accounts = everywhere ? [] : await turn.accounts(turn.field('accounts', []));
	if (!everywhere && !accounts.length) turn.stop('Choose the accounts to delete it from', 'To delete it everywhere, set Delete From to Every Account.');
	return await onLive(turn, 'delete-live', { accounts: everywhere ? 'all' : accounts.map((a) => a.id) }, 'The live post was not deleted');
}

async function getAll(turn: Turn): Promise<IDataObject[]> {
	const f = turn.field<IDataObject>('filters', {});
	const qs = filled({
		status: list(f.status).join(','),
		search: f.search,
		accounts: (await turn.accounts(f.accounts)).map((a) => a.id).join(','),
		platforms: list(f.platforms).join(','),
		from: time(f.from),
		to: time(f.to),
	});
	return await pages(turn.ctx, '/posts', 'posts', { qs, most: turn.field('returnAll', false) ? Infinity : turn.field<number>('limit', 50), itemIndex: turn.i });
}

export const operations: Operations = {
	create,
	schedule,
	reschedule,
	update,
	retry,
	editLive,
	deleteLive,
	getAll,
	check: (turn) => turn.call('POST', '/check', { body: { post_id: turn.id('postId') }, safe: true }),
	delete: (turn) => turn.call('DELETE', `/posts/${turn.id('postId')}`),
	get: async (turn) => given(turn, await turn.call('GET', `/posts/${turn.id('postId')}`)),
	review: async (turn) => given(turn, await toReview(turn, turn.id('postId'), timeIn(turn, 'suggestedTime'))),
	insights: (turn) => turn.call('GET', `/posts/${turn.id('postId')}/insights`),
	unschedule: async (turn) => given(turn, await turn.call('POST', `/posts/${turn.id('postId')}/unschedule`)),
};
