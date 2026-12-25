import type { IDataObject, INodeProperties } from 'n8n-workflow';
import { accountsField, limit, returnAll } from '../helpers/fields';
import { day } from '../helpers/values';
import type { Operations } from './types';

const on = (...operation: string[]) => ({ show: { resource: ['openTime'], operation } });

export const fields: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['openTime'] } },
		options: [
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get the times in your posting plan, and which are free',
				action: 'Get many open times',
				annotations: { effect: 'read' },
			},
			{
				name: 'Get Next',
				value: 'getNext',
				description: 'Get the next free time in your posting plan',
				action: 'Get the next open time',
				annotations: { effect: 'read' },
			},
		],
		default: 'getNext',
	},
	accountsField({
		displayOptions: on('getAll', 'getNext'),
		description:
			'Whose posting plan. Leave empty for all of them. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	}),
	{
		displayName: 'Days',
		name: 'days',
		type: 'number',
		typeOptions: { minValue: 1, maxValue: 62 },
		displayOptions: on('getAll'),
		default: 14,
		description: 'How many days to look at',
	},
	returnAll({ displayOptions: on('getAll'), default: true }),
	limit({ displayOptions: on('getAll') }),
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: on('getAll'),
		options: [
			{
				displayName: 'First Day',
				name: 'from',
				type: 'dateTime',
				typeOptions: { dateOnly: true },
				default: '',
				description: 'Today when left out',
			},
			{
				displayName: 'Taken Times Too',
				name: 'taken',
				type: 'boolean',
				default: true,
				description: 'Whether to return the times that already have a post as well',
			},
		],
	},
];

export const operations: Operations = {
	async getNext(turn) {
		const accounts = (await turn.accounts(turn.field('accounts', []))).map((a) => a.id);
		return await turn.call('GET', '/slots/next', { qs: accounts.length ? { accounts: accounts.join(',') } : {} });
	},

	async getAll(turn) {
		const accounts = (await turn.accounts(turn.field('accounts', []))).map((a) => a.id);
		const options = turn.field<IDataObject>('options', {});
		const { slots, time_zone } = await turn.call<{ slots: IDataObject[]; time_zone: string }>('GET', '/slots', {
			qs: {
				days: turn.field<number>('days', 14),
				...(accounts.length ? { accounts: accounts.join(',') } : {}),
				...(options.from ? { from: day(options.from) } : {}),
			},
		});
		const open = options.taken ? slots : slots.filter((s) => !s.taken);
		const some = turn.field('returnAll', true) ? open : open.slice(0, turn.field<number>('limit', 50));
		return some.map((s) => ({ ...s, time_zone }));
	},
};
