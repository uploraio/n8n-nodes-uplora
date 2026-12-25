import type { IDataObject, INodeProperties } from 'n8n-workflow';
import { accountsOf, simpleAccount } from '../helpers/accounts';
import { limit, returnAll, simplify } from '../helpers/fields';
import { list } from '../helpers/values';
import { PLATFORMS } from './post/platforms';
import type { Operations } from './types';

const on = (...operation: string[]) => ({ show: { resource: ['account'], operation } });

export const fields: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['account'] } },
		options: [
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get the connected accounts, with their IDs and whether each can post',
				action: 'Get many accounts',
				annotations: { effect: 'read' },
			},
		],
		default: 'getAll',
	},
	returnAll({ displayOptions: on('getAll'), default: true }),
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
				displayName: 'Group',
				name: 'group',
				type: 'string',
				default: '',
				description: 'Only the accounts in this group of yours, by its name',
			},
			{
				displayName: 'Platforms',
				name: 'platforms',
				type: 'multiOptions',
				options: PLATFORMS.map((p) => ({ name: p.displayName, value: p.name })),
				default: [],
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				options: [
					{ name: 'Connected', value: 'active' },
					{ name: 'Needs to Be Connected Again', value: 'needs_login' },
					{ name: "Over the Plan's Accounts", value: 'waiting' },
				],
				default: 'active',
			},
		],
	},
	simplify({ displayOptions: on('getAll') }),
];

export const operations: Operations = {
	async getAll(turn) {
		const f = turn.field<IDataObject>('filters', {});
		const platforms = list(f.platforms);
		const all = (await accountsOf(turn.ctx)).filter(
			(a) =>
				(!platforms.length || platforms.includes(a.platform)) &&
				(!f.status || a.status === f.status) &&
				(!f.group || a.groups.some((g) => g.toLowerCase() === String(f.group).trim().toLowerCase())),
		) as unknown as IDataObject[];
		const some = turn.field('returnAll', true) ? all : all.slice(0, turn.field<number>('limit', 50));
		return turn.field('simplify', true) ? some.map(simpleAccount) : some;
	},
};
