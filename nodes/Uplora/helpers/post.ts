import type { IDataObject, JsonObject } from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';
import { pause } from '../transport/api';
import { accountsOf, named } from './accounts';
import type { Turn } from './turn';
import { short } from './values';

/** An account a post doesn't go to, or didn't go out on, with the reason in Uplora's words. */
type Off = { account_id: string | null; platform: string; reason?: string | null };
type Delivery = IDataObject & { account_id: string | null; platform: string; status: string; error: string | null };
type Check = Off & { ready: boolean; issues: { level: string; field: string | null }[] };

const linkTo = (id: unknown) => `https://uplora.io/app/posts/${String(id)}`;

/** A post in short: where it stands, and how it went on each account. */
export function simplePost(post: IDataObject): IDataObject {
	const delivery = post.delivery as Delivery[];
	return {
		id: post.id,
		status: post.status,
		caption: post.caption,
		scheduled_at: post.scheduled_at,
		author: post.author,
		open_in_uplora: post.open_in_uplora,
		accounts: (post.targets as IDataObject[]).map((t) => {
			const d = delivery.find((x) => x.account_id === t.account_id && x.platform === t.platform);
			return {
				account_id: t.account_id,
				platform: t.platform,
				status: d?.status ?? null,
				url: d?.url ?? null,
				published_at: d?.published_at ?? null,
				why_not: d?.error ?? null,
			};
		}),
	};
}

/** Every account and its reason: "Instagram @sunhouse: Add a photo or a video. X @maya: ..." */
export async function reasons(turn: Turn, off: Off[]): Promise<string> {
	const all = await accountsOf(turn.ctx);
	return off
		.map((a) => `${named(all, a.account_id, a.platform)}: ${(a.reason ?? "It isn't ready").trim()}`)
		.map((said) => (/[.!?]$/.test(said) ? said : `${said}.`))
		.join(' ');
}

/** A post by its first words, for a note about one of many. */
const called = (post: IDataObject) => (post.caption ? `"${short(post.caption, 40)}"` : 'A post');

/**
 * Does something with a draft. When this step made it and that's refused, the draft is still in Uplora, so the refusal says
 * where. When only the answer got lost, it may be one no more.
 */
export async function withDraft<T>(turn: Turn, id: string, doing: Promise<T>): Promise<T> {
	try {
		return await doing;
	} catch (error) {
		const where = `${error.httpCode ? 'The post is saved as a draft' : 'The post'}: ${linkTo(id)}`;
		if (turn.kept.post === id) error.description = [error.description, where].filter(Boolean).join(' ');
		throw new NodeApiError(turn.ctx.getNode(), error as JsonObject);
	}
}

/**
 * Looks at a post before anything is made or sent. Uplora sends a post to the accounts that are ready for it and leaves the
 * others out, so this only stops when nobody is, or when one that isn't should stop it all. No draft is left behind then.
 */
export async function mustBeReady(turn: Turn, body: IDataObject, allOrNothing: boolean): Promise<void> {
	const { ready, accounts } = await turn.call<{ ready: boolean; accounts: Check[] }>('POST', '/check', { body, safe: true });
	const off = accounts.filter((a) => !a.ready);
	if (ready || (!allOrNothing && off.length < accounts.length)) return;
	const inSettings = off.some((a) => a.issues.some((x) => x.level === 'block' && x.field?.startsWith('options.')));
	turn.stop(
		off.length < accounts.length ? "Nothing was posted, because an account isn't ready" : "This post isn't ready to go out",
		[await reasons(turn, off), inSettings ? 'What only one platform asks for is under Platform Settings.' : ''].join(' ').trim(),
	);
}

/** Whether a post is still going somewhere. One that somebody finishes on their phone is theirs now, however long it takes. */
const onItsWay = (post: IDataObject) => (post.delivery as Delivery[]).some((d) => ['pending', 'publishing'].includes(d.status) && !d.waits_for_you);

/** Follows a post until it's out everywhere, or for so many minutes. */
async function follow(turn: Turn, post: IDataObject, minutes: number): Promise<IDataObject> {
	const until = Date.now() + minutes * 60_000;
	let now = post;
	// Words are out in seconds, and a video takes its platform minutes.
	for (let wait = 3; onItsWay(now) && Date.now() < until; wait = Math.min(wait + 2, 15)) {
		await pause(turn.ctx, wait);
		now = await turn.call('GET', `/posts/${String(post.id)}`);
	}
	const delivery = now.delivery as Delivery[];
	const failed = delivery.filter((d) => d.status === 'failed').map((d) => ({ ...d, reason: d.error }));
	if (failed.length) {
		const why = await reasons(turn, failed);
		if (failed.length === delivery.length) turn.stop('The post did not go out', `${why} It is in Uplora: ${linkTo(now.id)}`);
		turn.note(`${called(now)} is not out everywhere. ${why}`, 'failed', '{count} posts are not out everywhere');
	}
	if (onItsWay(now)) turn.note(`${called(now)} was still on its way after ${minutes} minutes`, 'waiting', '{count} posts were still on their way');
	return now;
}

/** Goes on with a post an earlier try of this step sent. Where it didn't work, a second try is what somebody asked for. */
export async function goOn(turn: Turn, post: IDataObject, minutes: number): Promise<IDataObject> {
	const path = `/posts/${String(post.id)}`;
	let now = post;
	if (post.status === 'failed') {
		await turn.call('POST', `${path}/retry`, { body: {} });
		now = await turn.call('GET', path);
	}
	return minutes > 0 ? await follow(turn, now, minutes) : now;
}

/** Gives a saved post its time: a moment, "next" or "now". Then it can wait until the post is live, for so many minutes. */
export async function send(turn: Turn, id: string, at: string, minutes: number): Promise<{ post: IDataObject; more: IDataObject }> {
	const sent = await withDraft(turn, id, turn.call('POST', `/posts/${id}/schedule`, { body: { at }, once: 'schedule' }));
	const left = sent.left_out as Off[];
	let post = sent.post as IDataObject;
	if (left.length) {
		const n = left.length === 1 ? 'an account' : `${left.length} accounts`;
		turn.note(`${called(post)} left out ${n}. ${await reasons(turn, left)}`, 'left out', "{count} posts left out accounts that weren't ready");
	}
	if (minutes > 0) post = await follow(turn, post, minutes);
	return { post, more: { at_local: sent.at_local, left_out: left as unknown as IDataObject[] } };
}

/** A post as the step gives it on: in short, or whole. `more` is what the call said besides the post. */
export function given(turn: Turn, post: IDataObject, more: IDataObject = {}): IDataObject {
	return { ...(turn.field('simplify', true) ? simplePost(post) : post), ...more };
}
