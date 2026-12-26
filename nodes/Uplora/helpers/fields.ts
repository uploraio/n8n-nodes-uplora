import type { INodeProperties } from 'n8n-workflow';

/* Fields that more than one operation has. Each says where it shows with displayOptions. */

type Over = Partial<INodeProperties> & Pick<INodeProperties, 'displayOptions'>;

export const accountsField = (over: Partial<INodeProperties>): INodeProperties => ({
	displayName: 'Account Names or IDs',
	name: 'accounts',
	type: 'multiOptions',
	typeOptions: { loadOptionsMethod: 'getAccounts' },
	default: [],
	description:
		'A handle like @name works too. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	...over,
});

/** Finds a post, a file or a repost: in a list, by its ID, or by its address in Uplora, where `address` is how one starts. */
const locator = (displayName: string, name: string, search: string, searchable: boolean, over: Over, address?: string): INodeProperties => ({
	displayName,
	name,
	type: 'resourceLocator',
	default: { mode: 'list', value: '' },
	required: true,
	modes: [
		{
			displayName: 'From List',
			name: 'list',
			type: 'list',
			typeOptions: { searchListMethod: search, searchable },
		},
		{
			displayName: 'By ID',
			name: 'id',
			type: 'string',
			placeholder: 'e.g. 7c9e6679-7425-40de-944b-e07fc1f90ae7',
			validation: [
				{
					type: 'regex',
					properties: { regex: '^\\s*[0-9a-fA-F-]{36}\\s*$', errorMessage: 'An ID has 36 characters, like 7c9e6679-7425-40de-944b-e07fc1f90ae7' },
				},
			],
		},
		...(address
			? [
					{
						displayName: 'By URL',
						name: 'url',
						type: 'string' as const,
						placeholder: 'e.g. https://uplora.io/app/posts/7c9e6679-7425-40de-944b-e07fc1f90ae7',
						extractValue: { type: 'regex' as const, regex: `${address}([0-9a-fA-F-]{36})` },
						validation: [
							{
								type: 'regex' as const,
								properties: { regex: `${address}[0-9a-fA-F-]{36}`, errorMessage: "This is not the address of a post in Uplora" },
							},
						],
					},
				]
			: []),
	],
	...over,
});

/** As the browser shows it, or as Uplora gives it on (open_in_uplora), with the workspace first. n8n wants one group, and that's the ID's. */
const POST_ADDRESS = '^https://uplora\\.io/app/(?:go\\?ws=[0-9a-fA-F-]{36}&to=/app/)?posts/';

export const postField = (over: Over) => locator('Post', 'postId', 'searchPosts', true, over, POST_ADDRESS);
export const fileField = (over: Over) => locator('File', 'fileId', 'searchFiles', false, over);
export const repostField = (over: Over) => locator('Repost', 'repostId', 'searchReposts', false, over);

export const returnAll = (over: Over): INodeProperties => ({
	displayName: 'Return All',
	name: 'returnAll',
	type: 'boolean',
	default: false,
	description: 'Whether to return all results or only up to a given limit',
	...over,
});

export const limit = (over: Over): INodeProperties => ({
	displayName: 'Limit',
	name: 'limit',
	type: 'number',
	typeOptions: { minValue: 1 },
	default: 50,
	description: 'Max number of results to return',
	...over,
	displayOptions: { ...over.displayOptions, show: { ...over.displayOptions?.show, returnAll: [false] } },
});

export const simplify = (over: Over): INodeProperties => ({
	displayName: 'Simplify',
	name: 'simplify',
	type: 'boolean',
	default: true,
	description: 'Whether to return a simplified version of the response instead of the raw data',
	...over,
});

/** A time picked in n8n carries no time zone, so each field with one says whose clock it is. */
export const CLOCK = "On your Uplora workspace's clock, the one its calendar shows. A time with its own offset, like one from an expression, is taken as it is.";
