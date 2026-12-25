import type { INodeProperties, INodePropertyCollection, INodePropertyOptions } from 'n8n-workflow';

/*
 * Platform Settings: a part for each platform, used by every chosen account there. The names are the API's own, in camel
 * case, and helpers/draft.ts puts them where the API has them.
 *
 * The words and what a platform can't do without show at once, empty. Everything else waits under Settings until somebody
 * adds it, because n8n sends each field that shows, and a draft's title would be changed along with who can watch it.
 */

export const byName = (a: { displayName: string }, b: { displayName: string }) => a.displayName.localeCompare(b.displayName);

const settings = (...options: INodeProperties[]): INodeProperties => ({
	displayName: 'Settings',
	name: 'settings',
	type: 'collection',
	placeholder: 'Add Setting',
	default: {},
	options: options.sort(byName),
});

const caption = (displayName = 'Caption'): INodeProperties => ({
	displayName,
	name: 'caption',
	type: 'string',
	typeOptions: { rows: 3 },
	default: '',
	description: 'Other words for this platform. Leave empty for the caption above.',
});

const title = (displayName: string, description: string): INodeProperties => ({ displayName, name: 'title', type: 'string', default: '', description });

const link = (placeholder: string, description: string): INodeProperties => ({
	displayName: 'Link',
	name: 'link',
	type: 'string',
	default: '',
	placeholder: `e.g. ${placeholder}`,
	description,
});

/** Off without it, and already on once it's added: whoever adds it wants that. */
const turnOn = (displayName: string, name: string, description: string): INodeProperties => ({
	displayName,
	name,
	type: 'boolean',
	default: true,
	description,
});

/** The other way round. */
const turnOff = (displayName: string, name: string, description: string): INodeProperties => ({
	displayName,
	name,
	type: 'boolean',
	default: false,
	description,
});

const FIRST_COMMENT: INodeProperties = {
	displayName: 'First Comment',
	name: 'firstComment',
	type: 'string',
	typeOptions: { rows: 2 },
	default: '',
	description: 'Another first comment for this platform, in place of the one under Additional Fields',
};

const CROPS: INodePropertyOptions[] = [
	{ name: 'As It Is', value: 'original' },
	{ name: 'Portrait (4:5)', value: '4:5' },
	{ name: 'Square (1:1)', value: '1:1' },
	{ name: 'Vertical (9:16)', value: '9:16' },
	{ name: 'Wide (1.91:1)', value: '1.91:1' },
	{ name: 'Wide (16:9)', value: '16:9' },
];

const crop = (...shapes: string[]): INodeProperties => ({
	displayName: 'Crop',
	name: 'shape',
	type: 'options',
	options: CROPS.filter((c) => shapes.includes(String(c.value))),
	default: 'original',
	description: "The shape pictures and videos get here. Without it, the one nearest to the file's own.",
});

/** Instagram's and Facebook's. */
const FORMAT: INodeProperties = {
	displayName: 'Format',
	name: 'format',
	type: 'options',
	options: [
		{ name: 'Post', value: 'post' },
		{ name: 'Reel', value: 'reel' },
		{ name: 'Story', value: 'story' },
	],
	default: 'story',
	description: 'What it goes out as. Without it, Uplora goes by the files.',
};

export const PLATFORMS: INodePropertyCollection[] = [
	{
		displayName: 'Bluesky',
		name: 'bluesky',
		values: [caption(), settings(FIRST_COMMENT)],
	},
	{
		displayName: 'Discord',
		name: 'discord',
		values: [caption('Message')],
	},
	{
		displayName: 'Facebook',
		name: 'facebook',
		values: [
			caption(),
			settings(
				FIRST_COMMENT,
				crop('original', '4:5', '1:1', '16:9'),
				FORMAT,
				turnOff('Link Preview', 'card', 'Whether a post without files shows its first link as a card'),
			),
		],
	},
	{
		displayName: 'Google Business Profile',
		name: 'gbp',
		values: [
			caption('Text'),
			settings(
				{
					displayName: 'Button',
					name: 'button',
					type: 'options',
					options: [
						{ name: 'Book', value: 'BOOK' },
						{ name: 'Buy', value: 'SHOP' },
						{ name: 'Call Now', value: 'CALL' },
						{ name: 'Learn More', value: 'LEARN_MORE' },
						{ name: 'Order Online', value: 'ORDER' },
						{ name: 'Sign Up', value: 'SIGN_UP' },
					],
					default: 'LEARN_MORE',
					description: 'A button under an update or an event. All but Call Now need a link.',
				},
				{
					displayName: 'Coupon Code',
					name: 'coupon',
					type: 'string',
					default: '',
					description: 'For an offer',
				},
				{
					displayName: 'First Day',
					name: 'start',
					type: 'dateTime',
					typeOptions: { dateOnly: true },
					default: '',
					description: 'For an offer or event',
				},
				{
					displayName: 'Last Day',
					name: 'end',
					type: 'dateTime',
					typeOptions: { dateOnly: true },
					default: '',
					description: 'For an offer or event',
				},
				link('https://example.com/spring', 'Where the button or the offer leads'),
				{
					displayName: 'Terms',
					name: 'terms',
					type: 'string',
					default: '',
					description: 'For an offer',
				},
				title('Title', 'The name of the offer or event, up to 58 characters'),
				{
					displayName: 'Type',
					name: 'type',
					type: 'options',
					options: [
						{ name: 'Event', value: 'event' },
						{ name: 'Offer', value: 'offer' },
					],
					default: 'offer',
					description: "Without it, it's an update",
				},
			),
		],
	},
	{
		displayName: 'Instagram',
		name: 'instagram',
		values: [
			caption(),
			settings(
				FIRST_COMMENT,
				{
					displayName: 'Collaborators',
					name: 'collaborators',
					type: 'string',
					default: '',
					placeholder: 'e.g. mayafilms, sunhousecoffee',
					description: 'Up to 3 usernames to invite, with commas between',
				},
				crop('original', '4:5', '1:1', '9:16'),
				FORMAT,
				turnOff('Show Reel on Profile Grid', 'feed', 'Whether a Reel also shows on the profile grid'),
				{
					displayName: 'Sound Name',
					name: 'audioName',
					type: 'string',
					default: '',
					description: 'What a Reel\'s sound is called in place of "Original audio"',
				},
				{
					displayName: 'Trial Reel',
					name: 'trial',
					type: 'options',
					options: [
						{ name: 'Instagram Shares It if It Does Well', value: 'performance' },
						{ name: 'You Share It Later', value: 'manual' },
					],
					default: 'performance',
					description: "Shows a Reel to people who don't follow the account first. What happens after that is your choice.",
				},
			),
		],
	},
	{
		displayName: 'LinkedIn',
		name: 'linkedin',
		values: [
			caption(),
			settings(
				FIRST_COMMENT,
				crop('original', '4:5', '1:1', '16:9', '1.91:1'),
				title('Document Title', "The title on a PDF or slides, up to 58 characters. Without it, the file's name."),
			),
		],
	},
	{
		displayName: 'Mastodon',
		name: 'mastodon',
		values: [caption(), settings(FIRST_COMMENT)],
	},
	{
		displayName: 'Pinterest',
		name: 'pinterest',
		values: [
			{
				displayName: 'Board Name or ID',
				name: 'board',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getBoards', loadOptionsDependsOn: ['accounts'] },
				default: '',
				description:
					'A pin needs a board. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			title('Title', 'Up to 100 characters. Leave empty to take it from the caption.'),
			caption('Description'),
			link('https://example.com/recipe', 'Where the pin leads'),
		],
	},
	{
		displayName: 'Slack',
		name: 'slack',
		values: [caption('Message')],
	},
	{
		displayName: 'Telegram',
		name: 'telegram',
		values: [caption('Message')],
	},
	{
		displayName: 'Threads',
		name: 'threads',
		values: [
			caption(),
			settings(
				FIRST_COMMENT,
				crop('original', '4:5', '1:1'),
				{
					displayName: 'Quote',
					name: 'quote',
					type: 'string',
					default: '',
					placeholder: 'e.g. https://www.threads.com/@name/post/...',
					description: 'The link to a Threads post this one quotes. Only for posts without files.',
				},
				{
					displayName: 'Topic',
					name: 'topic',
					type: 'string',
					default: '',
					description: "Without it, the caption's first hashtag",
				},
				{
					displayName: 'Who Can Reply',
					name: 'replyControl',
					type: 'options',
					options: [
						{ name: 'Anyone', value: 'everyone' },
						{ name: 'Mentioned Only', value: 'mentioned_only' },
						{ name: 'Profiles You Follow', value: 'accounts_you_follow' },
						{ name: 'Your Followers', value: 'followers_only' },
					],
					default: 'followers_only',
				},
			),
		],
	},
	{
		displayName: 'TikTok',
		name: 'tiktok',
		values: [
			{
				displayName: 'Who Can Watch Name or ID',
				name: 'privacy',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getAudiences', loadOptionsDependsOn: ['accounts'] },
				default: '',
				description:
					'TikTok needs an answer before it posts. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			caption(),
			settings(
				turnOn('Comments', 'comment', 'Whether people can comment'),
				turnOn('Duets', 'duet', 'Whether people can duet with it'),
				turnOn('Finish in TikTok', 'draft', "Whether it goes to the account's TikTok inbox, to finish and post in the app"),
				turnOn('Made with AI', 'ai', 'Whether TikTok labels it as made with AI'),
				turnOn('Paid Partnership', 'brandPartner', 'Whether it promotes another brand for something in return'),
				turnOn('Promotes Your Own Business', 'brandOwn', 'Whether TikTok shows it as promotional content'),
				turnOn('Stitches', 'stitch', 'Whether people can stitch it'),
			),
		],
	},
	{
		displayName: 'Tumblr',
		name: 'tumblr',
		values: [caption()],
	},
	{
		displayName: 'WordPress',
		name: 'wordpress',
		values: [
			title('Title', 'Leave empty to take it from the caption'),
			caption('Text'),
			settings({
				displayName: 'Category Names or IDs',
				name: 'categories',
				type: 'multiOptions',
				typeOptions: { loadOptionsMethod: 'getCategories', loadOptionsDependsOn: ['accounts'] },
				default: [],
				description:
					'Without any, the site\'s default. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			}),
		],
	},
	{
		displayName: 'X',
		name: 'x',
		values: [caption(), settings(FIRST_COMMENT, crop('original', '1:1', '16:9', '1.91:1'))],
	},
	{
		displayName: 'YouTube',
		name: 'youtube',
		values: [
			title('Title', 'Up to 100 characters. Leave empty to take it from the caption.'),
			caption('Description'),
			{
				displayName: 'Made for Kids',
				name: 'kids',
				type: 'options',
				options: [
					{ name: 'Choose', value: '' },
					{ name: 'No', value: false },
					{ name: 'Yes', value: true },
				],
				default: '',
				description: 'YouTube needs an answer before it takes a video',
			},
			settings(
				FIRST_COMMENT,
				turnOn('Altered or Synthetic', 'ai', 'Whether it has altered or synthetic content that looks real'),
				{
					displayName: 'Category',
					name: 'category',
					type: 'options',
					options: [
						{ name: 'Autos & Vehicles', value: '2' },
						{ name: 'Comedy', value: '23' },
						{ name: 'Education', value: '27' },
						{ name: 'Entertainment', value: '24' },
						{ name: 'Film & Animation', value: '1' },
						{ name: 'Gaming', value: '20' },
						{ name: 'Howto & Style', value: '26' },
						{ name: 'Music', value: '10' },
						{ name: 'News & Politics', value: '25' },
						{ name: 'Nonprofits & Activism', value: '29' },
						{ name: 'People & Blogs', value: '22' },
						{ name: 'Pets & Animals', value: '15' },
						{ name: 'Science & Technology', value: '28' },
						{ name: 'Sports', value: '17' },
						{ name: 'Travel & Events', value: '19' },
					],
					default: '22',
				},
				crop('original', '16:9'),
				{
					displayName: 'Format',
					name: 'format',
					type: 'options',
					options: [
						{ name: 'Short', value: 'short' },
						{ name: 'Video', value: 'video' },
					],
					default: 'short',
					description: 'What it goes out as. Without it, Uplora goes by the video.',
				},
				turnOn('Paid Promotion', 'paid', 'Whether it has paid product placement or a sponsorship'),
				{
					displayName: 'Playlist Names or IDs',
					name: 'playlists',
					type: 'multiOptions',
					typeOptions: { loadOptionsMethod: 'getPlaylists', loadOptionsDependsOn: ['accounts'] },
					default: [],
					description:
						'The video goes in once it is live. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
				},
				{
					displayName: 'Related Video Name or ID',
					name: 'related',
					type: 'options',
					typeOptions: { loadOptionsMethod: 'getVideos', loadOptionsDependsOn: ['accounts'] },
					default: '',
					description:
						'The video a Short leads to. You set it in YouTube Studio, and Uplora reminds you. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
				},
				{
					displayName: 'Tags',
					name: 'tags',
					type: 'string',
					default: '',
					placeholder: 'e.g. coffee, latte art, home barista',
					description: "Words for YouTube's search that viewers don't see, with commas between",
				},
				turnOff('Tell Subscribers', 'notify', 'Whether YouTube tells subscribers about it'),
				{
					displayName: 'Who Can Watch',
					name: 'privacy',
					type: 'options',
					options: [
						{ name: 'Private', value: 'private' },
						{ name: 'Public', value: 'public' },
						{ name: 'Unlisted', value: 'unlisted' },
					],
					default: 'private',
					description: 'Without it, everyone',
				},
			),
		],
	},
];
