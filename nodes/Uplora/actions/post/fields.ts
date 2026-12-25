import type { INodeProperties } from 'n8n-workflow';
import { accountsField, CLOCK, limit, postField, returnAll, simplify } from '../../helpers/fields';
import { byName, PLATFORMS } from './platforms';

const on = (...operation: string[]) => ({ show: { resource: ['post'], operation } });

const operations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['post'] } },
	options: [
		{
			name: 'Check',
			value: 'check',
			description: 'See whether each account can take a draft, and what is missing',
			action: 'Check a post',
			annotations: { effect: 'read' },
		},
		{
			name: 'Create',
			value: 'create',
			description: 'Make a post, and save it as a draft, schedule it, send it for review or post it right away',
			action: 'Create a post',
			annotations: { effect: 'write' },
		},
		{
			name: 'Delete',
			value: 'delete',
			description: 'Delete a draft or a scheduled post from Uplora',
			action: 'Delete a post',
			annotations: { effect: 'write', destructive: true },
		},
		{
			name: 'Delete Live',
			value: 'deleteLive',
			description: 'Delete a post that is already out, on the platforms themselves',
			action: 'Delete a live post',
			annotations: { effect: 'write', destructive: true },
		},
		{
			name: 'Edit Live',
			value: 'editLive',
			description: 'Change the words of a post that is already out, on the platforms that allow it',
			action: 'Edit a live post',
			annotations: { effect: 'write' },
		},
		{
			name: 'Get',
			value: 'get',
			description: 'Get a post, with its link on every account it went out on',
			action: 'Get a post',
			annotations: { effect: 'read' },
		},
		{
			name: 'Get Insights',
			value: 'insights',
			description: 'Get the views, likes, comments, shares and saves of a post',
			action: 'Get the insights of a post',
			annotations: { effect: 'read' },
		},
		{
			name: 'Get Many',
			value: 'getAll',
			description: 'Get a list of posts',
			action: 'Get many posts',
			annotations: { effect: 'read' },
		},
		{
			name: 'Reschedule',
			value: 'reschedule',
			description: 'Move a scheduled post to another time',
			action: 'Reschedule a post',
			annotations: { effect: 'write' },
		},
		{
			name: 'Retry',
			value: 'retry',
			description: 'Send a post again to the accounts it did not go out on',
			action: 'Retry a post',
			annotations: { effect: 'write' },
		},
		{
			name: 'Schedule',
			value: 'schedule',
			description: 'Give a draft its time, or post it right away',
			action: 'Schedule a post',
			annotations: { effect: 'write' },
		},
		{
			name: 'Send for Review',
			value: 'review',
			description: 'Ask the people who approve posts in your workspace to look at a draft',
			action: 'Send a post for review',
			annotations: { effect: 'write' },
		},
		{
			name: 'Unschedule',
			value: 'unschedule',
			description: 'Take a scheduled post off the calendar and keep it as a draft',
			action: 'Unschedule a post',
			annotations: { effect: 'write' },
		},
		{
			name: 'Update',
			value: 'update',
			description: 'Change a draft',
			action: 'Update a post',
			annotations: { effect: 'write' },
		},
	],
	default: 'create',
};

const caption: INodeProperties = {
	displayName: 'Caption',
	name: 'caption',
	type: 'string',
	typeOptions: { rows: 5 },
	default: '',
	placeholder: 'e.g. Fresh out of the oven. Come by before noon.',
	description: 'What every account says. A platform can have other words under Platform Settings.',
};

const platformSettings: INodeProperties = {
	displayName: 'Platform Settings',
	name: 'platformSettings',
	type: 'fixedCollection',
	placeholder: 'Add Platform',
	default: {},
	description: 'Other words for a platform, and what only that platform has, like a YouTube title or a Pinterest board',
	options: PLATFORMS,
};

/** The fields for the whole post that not every post needs. Create and Update both have them. */
const EXTRAS: INodeProperties[] = [
	{
		displayName: 'First Comment',
		name: 'firstComment',
		type: 'string',
		typeOptions: { rows: 2 },
		default: '',
		description: 'Posted as the first comment, on Instagram, YouTube, Facebook, X, LinkedIn, Threads, Bluesky and Mastodon',
	},
	{
		displayName: 'First Comment Delay (Minutes)',
		name: 'commentDelay',
		type: 'number',
		typeOptions: { minValue: 0, maxValue: 120 },
		default: 1,
		description: 'How long the first comment waits after the post is live',
	},
	{
		displayName: 'Follow-Up',
		name: 'followup',
		type: 'string',
		typeOptions: { rows: 2 },
		default: '',
		description: 'A reply that goes under the post once it has enough likes. Uplora watches for 3 days, on Instagram, Facebook, YouTube, Threads, Bluesky, Mastodon and X.',
	},
	{
		displayName: 'Follow-Up After (Likes)',
		name: 'followupLikes',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 50,
		description: 'How many likes the post has to pass before the follow-up goes up',
	},
	{
		displayName: 'Markdown',
		name: 'markdown',
		type: 'boolean',
		default: true,
		description: 'Whether **bold** and *italic* in the words become real bold and italic, instead of going out with their stars',
	},
	{
		displayName: 'Poll',
		name: 'poll',
		type: 'fixedCollection',
		default: {},
		description: 'A real poll on X, LinkedIn, Threads, Mastodon, Telegram and Discord. Everywhere else the answers are a numbered list under the caption.',
		options: [
			{
				displayName: 'Poll',
				name: 'poll',
				values: [
					{
						displayName: 'Answers',
						name: 'answers',
						type: 'string',
						typeOptions: { rows: 4 },
						default: '',
						description: '2 to 4 answers, one on each line. Up to 25 characters each fits every platform.',
					},
					{
						displayName: 'Open For',
						name: 'days',
						type: 'options',
						options: [
							{ name: '1 Day', value: 1 },
							{ name: '3 Days', value: 3 },
							{ name: '7 Days', value: 7 },
							{ name: '14 Days', value: 14 },
						],
						default: 1,
						description: 'How long people can vote. X stops at 7 days, and Threads sets its own end.',
					},
					{
						displayName: 'Question',
						name: 'question',
						type: 'string',
						default: '',
						description: 'Leave empty when the caption asks it',
					},
				],
			},
		],
	},
];

const ALT_TEXT: INodeProperties = {
	displayName: 'Alt Text',
	name: 'altText',
	type: 'string',
	typeOptions: { rows: 2 },
	default: '',
	description: "What is in the pictures, for people who can't see them. One line for each file, in the same order. Files from the library keep their own.",
};

const FILE_LIST: INodeProperties = {
	displayName: 'File Names or IDs',
	name: 'fileIds',
	type: 'multiOptions',
	typeOptions: { loadOptionsMethod: 'getFiles' },
	default: [],
	description:
		'The full list, in order. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
};

const NOT_READY: INodeProperties = {
	displayName: "If an Account Isn't Ready",
	name: 'notReady',
	type: 'options',
	options: [
		{ name: 'Post to the Others', value: 'others', description: 'The answer says which accounts were left out, and why' },
		{ name: 'Stop, and Post Nowhere', value: 'stop' },
	],
	default: 'others',
	description: 'What happens when one account can take the post and another cannot, like Instagram without a picture',
};

const WAIT: INodeProperties = {
	displayName: "Wait Until It's Live (Minutes)",
	name: 'waitMinutes',
	type: 'number',
	typeOptions: { minValue: 0, maxValue: 30 },
	default: 5,
	description: 'Hold this step until the post is out, for so many minutes at most, so the next step has its links. Only for posts that go out right away.',
};

export const fields: INodeProperties[] = [
	operations,

	/* ---------------- one saved post ---------------- */
	postField({ displayOptions: on('check', 'delete', 'deleteLive', 'editLive', 'get', 'insights', 'reschedule', 'retry', 'review', 'schedule', 'unschedule', 'update') }),

	/* ---------------- create ---------------- */
	accountsField({
		displayOptions: on('create'),
		description:
			'Where the post goes. A handle like @name works too, and a group stands for the accounts in it. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	}),
	{ ...caption, displayOptions: on('create') },
	{
		displayName: 'Files From',
		name: 'filesFrom',
		type: 'options',
		displayOptions: on('create'),
		options: [
			{ name: 'None', value: 'none', description: 'Words alone' },
			{ name: 'Previous Step', value: 'binary', description: 'Binary data of this item, like a file from Google Drive or a picture made with AI' },
			{ name: 'Uplora Library', value: 'library', description: 'Files already in Uplora' },
			{ name: 'Web Addresses', value: 'web', description: 'Links to files on the internet' },
		],
		default: 'none',
		description: 'Where the pictures, videos or documents come from. More than one makes a carousel.',
	},
	{
		displayName: 'Input Binary Fields',
		name: 'binaryFields',
		type: 'string',
		displayOptions: { show: { ...on('create').show, filesFrom: ['binary'] } },
		default: 'data',
		placeholder: 'e.g. data',
		hint: 'The fields with the files, with commas between. Empty takes all of them.',
		description: 'The names of the binary fields of this item that hold the files, in the order they are posted',
	},
	{
		displayName: 'Web Addresses',
		name: 'fileUrls',
		type: 'string',
		typeOptions: { rows: 2 },
		displayOptions: { show: { ...on('create').show, filesFrom: ['web'] } },
		default: '',
		placeholder: 'e.g. https://example.com/photo.jpg',
		description: 'One on each line, in the order they are posted. Each has to open the file itself. Share links from Dropbox and Google Drive work too.',
	},
	{
		displayName: 'File Names or IDs',
		name: 'fileIds',
		type: 'multiOptions',
		typeOptions: { loadOptionsMethod: 'getFiles' },
		displayOptions: { show: { ...on('create').show, filesFrom: ['library'] } },
		default: [],
		description:
			'The newest 200 are listed. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'When',
		name: 'when',
		type: 'options',
		displayOptions: on('create'),
		options: [
			{ name: 'At a Set Time', value: 'time' },
			{ name: 'At the Next Open Time', value: 'next', description: 'The next free time in your posting plan' },
			{ name: 'Right Away', value: 'now' },
			{ name: 'Save as Draft', value: 'draft', description: 'Nothing goes out until you schedule it' },
			{ name: 'Send for Review', value: 'review', description: 'Somebody in your workspace approves it first' },
		],
		default: 'draft',
	},

	/* ---------------- schedule, reschedule, review ---------------- */
	{
		displayName: 'When',
		name: 'when',
		type: 'options',
		displayOptions: on('schedule'),
		options: [
			{ name: 'At a Set Time', value: 'time' },
			{ name: 'At the Next Open Time', value: 'next', description: 'The next free time in your posting plan' },
			{ name: 'Right Away', value: 'now' },
		],
		default: 'next',
	},
	{
		displayName: 'Time',
		name: 'time',
		type: 'dateTime',
		required: true,
		displayOptions: { show: { ...on('create', 'schedule').show, when: ['time'] } },
		default: '',
		description: CLOCK,
	},
	{
		displayName: 'New Time',
		name: 'time',
		type: 'dateTime',
		required: true,
		displayOptions: on('reschedule'),
		default: '',
		description: CLOCK,
	},
	{
		displayName: 'Suggested Time',
		name: 'suggestedTime',
		type: 'dateTime',
		displayOptions: { show: { ...on('create').show, when: ['review'] } },
		default: '',
		description: `When you would like it to go out. Leave empty to let the reviewer choose. ${CLOCK}`,
	},
	{
		displayName: 'Suggested Time',
		name: 'suggestedTime',
		type: 'dateTime',
		displayOptions: on('review'),
		default: '',
		description: `When you would like it to go out. Leave empty to let the reviewer choose. ${CLOCK}`,
	},

	{ ...platformSettings, displayOptions: on('create') },
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: on('create'),
		options: [
			ALT_TEXT,
			...EXTRAS,
			NOT_READY,
			WAIT,
		].sort(byName),
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: on('schedule'),
		options: [NOT_READY, WAIT],
	},

	/* ---------------- update ---------------- */
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: on('update'),
		options: [
			accountsField({
				description:
					'The full list: accounts you leave out come off the post. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			}),
			caption,
			FILE_LIST,
			...EXTRAS,
		].sort(byName),
	},
	{ ...platformSettings, displayOptions: on('update') },

	/* ---------------- a post that's out ---------------- */
	{
		displayName: 'New Caption',
		name: 'caption',
		type: 'string',
		typeOptions: { rows: 5 },
		required: true,
		displayOptions: on('editLive'),
		default: '',
		description: 'The whole caption. It takes the place of the one that is there.',
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: on('editLive'),
		options: [
			accountsField({
				description:
					'Leave out to change it everywhere that shows the post\'s own caption. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			}),
			{
				displayName: 'Markdown',
				name: 'markdown',
				type: 'boolean',
				default: true,
				description: 'Whether **bold** and *italic* in the caption become real bold and italic',
			},
			{
				displayName: 'Title',
				name: 'title',
				type: 'string',
				default: '',
				description: 'A new title, on YouTube and WordPress',
			},
		],
	},
	{
		displayName: 'Delete From',
		name: 'deleteFrom',
		type: 'options',
		displayOptions: on('deleteLive'),
		options: [
			{ name: 'Chosen Accounts', value: 'chosen' },
			{ name: 'Every Account', value: 'all', description: 'Every one that lets Uplora delete it' },
		],
		default: 'chosen',
	},
	accountsField({ required: true, displayOptions: { show: { ...on('deleteLive').show, deleteFrom: ['chosen'] } } }),
	accountsField({
		displayOptions: on('retry'),
		description:
			'Leave empty for every account it did not go out on. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	}),

	/* ---------------- get many ---------------- */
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
			accountsField({}),
			{
				displayName: 'From',
				name: 'from',
				type: 'dateTime',
				default: '',
				description: 'Only posts that go or went out from here on',
			},
			{
				displayName: 'Platforms',
				name: 'platforms',
				type: 'multiOptions',
				options: PLATFORMS.map((p) => ({ name: p.displayName, value: p.name })),
				default: [],
			},
			{
				displayName: 'Search',
				name: 'search',
				type: 'string',
				default: '',
				description: 'Words in the caption, first comment, title, links or file names. Quotes keep words together.',
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'multiOptions',
				options: [
					{ name: 'Approved', value: 'approved' },
					{ name: 'Changes Requested', value: 'changes_requested' },
					{ name: 'Draft', value: 'draft' },
					{ name: 'Failed', value: 'failed' },
					{ name: 'In Review', value: 'in_review' },
					{ name: 'Posting', value: 'publishing' },
					{ name: 'Published', value: 'published' },
					{ name: 'Scheduled', value: 'scheduled' },
				],
				default: [],
			},
			{
				displayName: 'To',
				name: 'to',
				type: 'dateTime',
				default: '',
				description: 'Only posts that go or went out up to here',
			},
		],
	},

	simplify({ displayOptions: on('create', 'editLive', 'deleteLive', 'get', 'reschedule', 'review', 'schedule', 'unschedule', 'update') }),
];
