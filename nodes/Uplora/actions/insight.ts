import type { IDataObject, INodeProperties } from 'n8n-workflow';
import { accountsField, simplify } from '../helpers/fields';
import type { Operations } from './types';

const on = (...operation: string[]) => ({ show: { resource: ['insight'], operation } });

export const fields: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['insight'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Get how your accounts did against the period before, their top posts and best times',
				action: 'Get insights',
				annotations: { effect: 'read' },
			},
		],
		default: 'get',
	},
	{
		displayName: 'Period',
		name: 'range',
		type: 'options',
		displayOptions: on('get'),
		options: [
			{ name: 'Last 7 Days', value: '7d' },
			{ name: 'Last 28 Days', value: '28d' },
			{ name: 'Last 90 Days', value: '90d' },
			{ name: 'Last 12 Months', value: '12m' },
		],
		default: '28d',
	},
	accountsField({
		displayOptions: on('get'),
		description:
			'Leave empty for all of them. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	}),
	{
		displayName: 'Top Posts',
		name: 'top',
		type: 'number',
		typeOptions: { minValue: 1, maxValue: 50 },
		displayOptions: on('get'),
		default: 5,
		description: 'How many of the best posts to return',
	},
	simplify({ displayOptions: on('get') }),
];

export const operations: Operations = {
	async get(turn) {
		const accounts = (await turn.accounts(turn.field('accounts', []))).map((a) => a.id);
		const qs = { range: turn.field<string>('range'), top: turn.field<number>('top', 5), ...(accounts.length ? { accounts: accounts.join(',') } : {}) };
		const all = await turn.call('GET', '/insights', { qs });
		if (!turn.field('simplify', true)) return all;
		// Without the numbers of every single day, which are most of the answer.
		const { range, note, totals, accounts: each, top_posts, takeaways, best_times } = all;
		return { range, note, totals, accounts: each, top_posts, takeaways, best_times } as IDataObject;
	},
};
