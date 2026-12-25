import type { IDataObject, INodeProperties } from 'n8n-workflow';
import { accountsField, CLOCK, limit, repostField, returnAll, simplify } from '../helpers/fields';
import type { Turn } from '../helpers/turn';
import { time } from '../helpers/values';
import type { Operations } from './types';

const on = (...operation: string[]) => ({ show: { resource: ['repost'], operation } });

export const fields: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['repost'] } },
		options: [
			{
				name: 'Cancel',
				value: 'cancel',
				description: 'Cancel a repost that has not gone out yet',
				action: 'Cancel a repost',
				annotations: { effect: 'write', destructive: true },
			},
			{
				name: 'Create',
				value: 'create',
				description: 'Repost a post on X, Threads, Bluesky, Mastodon, LinkedIn or Tumblr, now or later',
				action: 'Create a repost',
				annotations: { effect: 'write' },
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get a list of reposts',
				action: 'Get many reposts',
				annotations: { effect: 'read' },
			},
			{
				name: 'Reschedule',
				value: 'reschedule',
				description: 'Move a repost to another time',
				action: 'Reschedule a repost',
				annotations: { effect: 'write' },
			},
		],
		default: 'create',
	},
	{
		displayName: 'Post Link',
		name: 'url',
		type: 'string',
		required: true,
		displayOptions: on('create'),
		default: '',
		placeholder: 'e.g. https://x.com/name/status/1234567890',
		description: 'The post to repost, on X, Threads, Bluesky, Mastodon, LinkedIn or Tumblr. On Threads, only posts from your own accounts.',
	},
	accountsField({
		required: true,
		displayOptions: on('create'),
		description:
			'Who reposts it: accounts on the same platform as the post. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	}),
	repostField({ displayOptions: on('cancel', 'reschedule') }),
	{
		displayName: 'When',
		name: 'when',
		type: 'options',
		displayOptions: on('create', 'reschedule'),
		options: [
			{ name: 'At a Set Time', value: 'time' },
			{ name: 'Right Away', value: 'now' },
		],
		default: 'time',
	},
	{
		displayName: 'Time',
		name: 'time',
		type: 'dateTime',
		required: true,
		displayOptions: { show: { ...on('create', 'reschedule').show, when: ['time'] } },
		default: '',
		description: CLOCK,
	},
	returnAll({ displayOptions: on('getAll') }),
	limit({ displayOptions: on('getAll') }),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: on('getAll'),
		options: [
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				options: [
					{ name: 'Failed', value: 'failed' },
					{ name: 'Out', value: 'done' },
					{ name: 'Scheduled', value: 'scheduled' },
				],
				default: 'scheduled',
			},
		],
	},
	simplify({ displayOptions: on('create', 'getAll', 'reschedule') }),
];

const at = (turn: Turn): string => {
	if (turn.field('when') === 'now') return 'now';
	const t = time(turn.field('time', ''));
	if (!t) turn.stop('Pick a time for the repost', 'The field Time is empty.');
	return t;
};

/** A repost in short: the post it's of, who reposts it, and where it stands. */
const given = (turn: Turn, r: IDataObject): IDataObject => {
	if (!turn.field('simplify', true)) return r;
	const post = r.post as IDataObject;
	return {
		id: r.id,
		status: r.status,
		platform: r.platform,
		account_id: r.account_id,
		account: r.account,
		at: r.at,
		at_local: r.at_local,
		post_url: post.url,
		url: r.url,
		why_not: r.error,
	};
};

export const operations: Operations = {
	async create(turn) {
		const accounts = (await turn.accounts(turn.field('accounts', []))).map((a) => a.id);
		if (!accounts.length) turn.stop('Choose who reposts it', 'Pick at least one account on the same platform as the post.');
		const body = { url: turn.field<string>('url').trim(), accounts, at: at(turn) };
		const { reposts } = await turn.call<{ reposts: IDataObject[] }>('POST', '/reposts', { body, once: 'repost' });
		return reposts.map((r) => given(turn, r));
	},

	reschedule: async (turn) => given(turn, await turn.call('POST', `/reposts/${turn.id('repostId')}/reschedule`, { body: { at: at(turn) } })),

	cancel: (turn) => turn.call('DELETE', `/reposts/${turn.id('repostId')}`),

	async getAll(turn) {
		const { status } = turn.field<IDataObject>('filters', {});
		const { reposts } = await turn.call<{ reposts: IDataObject[] }>('GET', '/reposts');
		const all = status ? reposts.filter((r) => r.status === status) : reposts;
		const some = turn.field('returnAll', false) ? all : all.slice(0, turn.field<number>('limit', 50));
		return some.map((r) => given(turn, r));
	},
};
