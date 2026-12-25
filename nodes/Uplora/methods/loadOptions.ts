import type { IDataObject, ILoadOptionsFunctions, INodePropertyOptions } from 'n8n-workflow';
import { accountsOf, GROUP, nameOf, pick, type Account } from '../helpers/accounts';
import { list } from '../helpers/values';
import { pages, uplora } from '../transport/api';

const STATUS: Record<string, string> = {
	needs_login: 'Has to be connected again in Uplora',
	waiting: "Over your plan's accounts, so nothing goes out on it",
};

const alphabetically = (a: INodePropertyOptions, b: INodePropertyOptions) => a.name.localeCompare(b.name);

/** The accounts of the workspace, and its groups after them. */
async function getAccounts(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const accounts = await accountsOf(this);
	const groups = [...new Set(accounts.flatMap((a) => a.groups))];
	return [
		...accounts.map((a) => ({ name: nameOf(a), value: a.id, description: STATUS[a.status] })).sort(alphabetically),
		...groups
			.map((g) => {
				const n = accounts.filter((a) => a.groups.includes(g)).length;
				return { name: `Group: ${g}`, value: `${GROUP}${g}`, description: `${n} ${n === 1 ? 'account' : 'accounts'} now, and whoever you add to it later` };
			})
			.sort(alphabetically),
	];
}

/** The chosen accounts on one platform. With none chosen there, or when an expression chooses, all of the workspace's. */
async function chosenOn(caller: ILoadOptionsFunctions, platform: string): Promise<Account[]> {
	const all = (await accountsOf(caller)).filter((a) => a.platform === platform && a.status === 'active');
	const chosen = caller.getCurrentNodeParameter('accounts');
	const ids = Array.isArray(chosen) ? pick(list(chosen), await accountsOf(caller)).chosen.map((a) => a.id) : [];
	const those = all.filter((a) => ids.includes(a.id));
	return those.length ? those : all;
}

/** What one kind of account offers, like a Pinterest account's boards. With more than one account, each says whose it is. */
async function offered(caller: ILoadOptionsFunctions, platform: string, path: string, read: (row: IDataObject) => INodePropertyOptions): Promise<INodePropertyOptions[]> {
	const accounts = await chosenOn(caller, platform);
	const each = await Promise.all(
		accounts.map(async (a) => {
			const answer = await uplora(caller, 'GET', `/accounts/${a.id}/${path}`);
			return (answer[path] as IDataObject[]).map((row) => {
				const option = read(row);
				return accounts.length > 1 ? { ...option, name: `${option.name} (${a.handle ?? a.name})` } : option;
			});
		}),
	);
	// Two TikTok accounts share the same few answers, and one of each is enough.
	const seen = new Set<unknown>();
	return each.flat().filter((o) => !seen.has(o.value) && seen.add(o.value));
}

async function getBoards(this: ILoadOptionsFunctions) {
	return await offered(this, 'pinterest', 'boards', (b) => ({ name: `${b.name as string}${b.secret ? ' (secret)' : ''}`, value: b.id as string }));
}

async function getPlaylists(this: ILoadOptionsFunctions) {
	return await offered(this, 'youtube', 'playlists', (p) => ({ name: p.title as string, value: p.id as string }));
}

async function getVideos(this: ILoadOptionsFunctions) {
	return await offered(this, 'youtube', 'videos', (v) => ({ name: v.title as string, value: v.id as string }));
}

async function getCategories(this: ILoadOptionsFunctions) {
	return await offered(this, 'wordpress', 'categories', (c) => ({ name: c.name as string, value: c.id as number }));
}

async function getAudiences(this: ILoadOptionsFunctions) {
	return await offered(this, 'tiktok', 'audiences', (a) => ({
		name: a.name as string,
		value: a.value as string,
		description: a.allowed ? undefined : "TikTok doesn't take this from Uplora yet",
	}));
}

const KIND: Record<string, string> = { video: 'Video', image: 'Picture', document: 'Document' };

/** The newest files in the library. */
async function getFiles(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const files = await pages(this, '/media', 'media', { most: 200 });
	return files.map((f) => ({ name: f.name as string, value: f.id as string, description: `${KIND[f.kind as string]}, added ${String(f.created_at).slice(0, 10)}` }));
}

export const loadOptions = { getAccounts, getAudiences, getBoards, getCategories, getFiles, getPlaylists, getVideos };
