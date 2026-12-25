import type { IDataObject, INodeProperties } from 'n8n-workflow';
import { PLATFORMS } from '../actions/post/platforms';
import type { Account } from './accounts';
import { day, filled, lines, list, number, text, yesNo } from './values';

/*
 * The form's fields, put the way Uplora's API takes a post. What was left empty isn't sent, so Uplora's own defaults hold.
 */

/** The fields every account on every platform has. The rest are settings. */
const WORDS: Record<string, string> = { caption: 'caption', firstComment: 'first_comment' };
/** The settings that sit right in an account's options. The rest are under the platform's own name. */
const GENERAL = ['board', 'format', 'link', 'shape', 'title'];
/** The fields that hold several things. */
const LISTS: Record<string, (value: unknown) => unknown> = {
	categories: (v) => list(v).map(Number),
	collaborators: list,
	playlists: list,
	tags: list,
	start: day,
	end: day,
};

/** The ones that are a yes or a no. */
const YES_NO = new Set(
	PLATFORMS.flatMap((p) => p.values)
		.flatMap((f) => (f.type === 'collection' ? (f.options as INodeProperties[]) : [f]))
		.filter((f) => f.type === 'boolean' || (f.type === 'options' && f.options?.some((o) => 'value' in o && typeof o.value === 'boolean')))
		.map((f) => f.name),
);

const snake = (name: string) => name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** What one platform's part of Platform Settings says, for one account there. Null when it says nothing. */
function settingsFor(platform: string, { settings, ...fields }: IDataObject): IDataObject | null {
	const words: IDataObject = {};
	const options: IDataObject = {};
	const own: IDataObject = {};
	for (const [name, value] of Object.entries(filled({ ...fields, ...(settings as IDataObject) }))) {
		if (name in WORDS) words[WORDS[name]] = text(value) as string;
		else if (GENERAL.includes(name) || (platform === 'youtube' && name === 'privacy')) options[name] = text(value) as string;
		else own[snake(name)] = (LISTS[name] ? LISTS[name](value) : YES_NO.has(name) ? yesNo(value) : text(value)) as IDataObject;
	}
	// TikTok wants to hear that a post promotes something at all, besides what.
	if (platform === 'tiktok' && (own.brand_own || own.brand_partner)) own.disclose = true;
	if (Object.keys(own).length) options[platform] = own;
	const said = { ...words, ...(Object.keys(options).length ? { options } : {}) };
	return Object.keys(said).length ? said : null;
}

/** Platform Settings, as each of these accounts gets them. A platform none of them is on is left alone. */
export function targetsFor(platforms: IDataObject, accounts: Pick<Account, 'id' | 'platform'>[]): IDataObject[] {
	return accounts.flatMap(({ id, platform }) => {
		const said = platforms[platform] ? settingsFor(platform, platforms[platform] as IDataObject) : null;
		return said ? [{ account_id: id, ...said }] : [];
	});
}

/** The fields that go with the caption, for every account. */
export function wordsFor(more: IDataObject): IDataObject {
	const poll = (more.poll as IDataObject | undefined)?.poll as IDataObject | undefined;
	return filled({
		markdown: more.markdown,
		first_comment: text(more.firstComment),
		comment_delay: number(more.commentDelay),
		followup: text(more.followup),
		followup_likes: number(more.followupLikes),
		poll: poll && { answers: lines(poll.answers), question: text(poll.question), days: number(poll.days) },
	});
}

/** What a change to a saved post takes off: a field somebody added and left empty. */
export const takenOff = (change: IDataObject): IDataObject => ({
	...(change.firstComment === '' ? { first_comment: '' } : {}),
	...(change.followup === '' ? { followup: '' } : {}),
	...(change.poll && !Object.keys(change.poll).length ? { poll: null } : {}),
});
