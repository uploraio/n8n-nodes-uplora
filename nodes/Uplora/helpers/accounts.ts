import type { IDataObject } from 'n8n-workflow';
import { uplora, type Caller } from '../transport/api';

export type Account = {
	id: string;
	platform: string;
	platform_name: string;
	handle: string | null;
	name: string | null;
	status: 'active' | 'needs_login' | 'waiting';
	groups: string[];
};

/** A group in the list of accounts, by its name. It stands for whoever is in it when the workflow runs. */
export const GROUP = 'group:';

/** "Instagram: @sunhousecoffee", as the list shows it. */
export const nameOf = (a: Pick<Account, 'platform_name' | 'handle' | 'name'>) => `${a.platform_name}: ${a.handle ?? a.name ?? 'no name'}`;

const asked = new WeakMap<object, Promise<Account[]>>();

/** Every account of the workspace, asked for once in a run however many items it has. */
export function accountsOf(caller: Caller): Promise<Account[]> {
	const known = asked.get(caller);
	if (known) return known;
	const answer = uplora<{ accounts: Account[] }>(caller, 'GET', '/accounts').then((r) => r.accounts);
	asked.set(caller, answer);
	answer.catch(() => asked.delete(caller));
	return answer;
}

const plain = (s: string | null) => (s ?? '').trim().toLowerCase().replace(/^@/, '');

function matches(wanted: string, all: Account[]): Account[] {
	if (wanted.startsWith(GROUP)) return all.filter((a) => a.groups.includes(wanted.slice(GROUP.length).trim()));
	const id = all.filter((a) => a.id === wanted);
	if (id.length) return id;
	const w = plain(wanted);
	const called = all.filter((a) => [a.handle, a.name, nameOf(a)].some((n) => plain(n) === w));
	return called.length ? called : all.filter((a) => a.platform === w || plain(a.platform_name) === w);
}

/**
 * The accounts somebody meant. The list gives ids and groups. An expression or an AI agent may also name one by its handle, or
 * by its platform when there's only one account on it.
 */
export function pick(wanted: string[], all: Account[]): { chosen: Account[]; why?: string } {
	const chosen = new Map<string, Account>();
	for (const w of wanted) {
		const found = matches(w, all);
		const group = w.startsWith(GROUP);
		if (!found.length) {
			return { chosen: [], why: group ? `There is no account in the group "${w.slice(GROUP.length)}" in Uplora` : `Uplora has no account "${w}"` };
		}
		if (found.length > 1 && !group) return { chosen: [], why: `"${w}" could be ${found.map(nameOf).join(' or ')}` };
		for (const a of found) chosen.set(a.id, a);
	}
	return { chosen: [...chosen.values()] };
}

/** An account inside a sentence, "Instagram @sunhousecoffee", from what an answer says about it. */
export const named = (all: Account[], id: unknown, platform: string): string => {
	const a = all.find((x) => x.id === id);
	return a ? [a.platform_name, a.handle ?? a.name].filter(Boolean).join(' ') : platform;
};

/** One account, as the simplified answer shows it. */
export const simpleAccount = (a: IDataObject): IDataObject => ({
	id: a.id,
	platform: a.platform,
	platform_name: a.platform_name,
	handle: a.handle,
	name: a.name,
	status: a.status,
	groups: a.groups,
	profile_url: a.profile_url,
	can_schedule: a.can_schedule,
	can_post_now: a.can_post_now,
});
