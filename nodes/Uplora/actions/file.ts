import type { IDataObject, INodeProperties } from 'n8n-workflow';
import { fileField, limit, returnAll, simplify } from '../helpers/fields';
import { fromWeb, simpleFile, upload } from '../helpers/files';
import type { Turn } from '../helpers/turn';
import { text } from '../helpers/values';
import { pages } from '../transport/api';
import type { Operations } from './types';

const on = (...operation: string[]) => ({ show: { resource: ['file'], operation } });

const ALT_TEXT: INodeProperties = {
	displayName: 'Alt Text',
	name: 'altText',
	type: 'string',
	typeOptions: { rows: 2 },
	default: '',
	description: "What is in the picture, for people who can't see it",
};

const COVER: INodeProperties = {
	displayName: 'Cover (Seconds)',
	name: 'coverSeconds',
	type: 'number',
	typeOptions: { minValue: 0, numberPrecision: 2 },
	default: 0,
	description: "The moment of a video its cover is taken from, on Instagram, TikTok and Pinterest",
};

const NAME: INodeProperties = {
	displayName: 'Name',
	name: 'name',
	type: 'string',
	default: '',
	description: 'What it is called in the library',
};

export const fields: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['file'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Get a file from the library, with or without its content',
				action: 'Get a file',
				annotations: { effect: 'read' },
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get a list of the files in the library',
				action: 'Get many files',
				annotations: { effect: 'read' },
			},
			{
				name: 'Update',
				value: 'update',
				description: "Change a file's name, alt text or cover",
				action: 'Update a file',
				annotations: { effect: 'write' },
			},
			{
				name: 'Upload',
				value: 'upload',
				description: 'Put a picture, video or document in the library',
				action: 'Upload a file',
				annotations: { effect: 'write' },
			},
		],
		default: 'upload',
	},
	{
		displayName: 'File From',
		name: 'fileFrom',
		type: 'options',
		displayOptions: on('upload'),
		options: [
			{ name: 'Previous Step', value: 'binary', description: 'Binary data of this item' },
			{ name: 'Web Address', value: 'web', description: 'A link to a file on the internet' },
		],
		default: 'binary',
	},
	{
		displayName: 'Input Binary Field',
		name: 'binaryField',
		type: 'string',
		required: true,
		displayOptions: { show: { ...on('upload').show, fileFrom: ['binary'] } },
		default: 'data',
		placeholder: 'e.g. data',
		hint: 'The name of the input binary field containing the file',
	},
	{
		displayName: 'Web Address',
		name: 'fileUrl',
		type: 'string',
		required: true,
		displayOptions: { show: { ...on('upload').show, fileFrom: ['web'] } },
		default: '',
		placeholder: 'e.g. https://example.com/photo.jpg',
		description: 'The address that opens the file itself. A share link from Dropbox or Google Drive works too.',
	},
	fileField({ displayOptions: on('get', 'update') }),
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: on('upload'),
		options: [ALT_TEXT, COVER, NAME],
	},
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: on('update'),
		options: [ALT_TEXT, COVER, NAME],
	},
	{
		displayName: 'Download',
		name: 'download',
		type: 'boolean',
		displayOptions: on('get'),
		default: false,
		description: 'Whether to give the next step the file itself too',
	},
	{
		displayName: 'Put Output File in Field',
		name: 'outputField',
		type: 'string',
		required: true,
		displayOptions: { show: { ...on('get').show, download: [true] } },
		default: 'data',
		hint: 'The name of the output binary field to put the file in',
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
				displayName: 'Kind',
				name: 'kind',
				type: 'options',
				options: [
					{ name: 'Documents', value: 'document' },
					{ name: 'Pictures', value: 'image' },
					{ name: 'Videos', value: 'video' },
				],
				default: 'image',
			},
		],
	},
	simplify({ displayOptions: on('get', 'getAll', 'update', 'upload') }),
];

const given = (turn: Turn, file: IDataObject) => (turn.field('simplify', true) ? simpleFile(file) : file);

const coverOf = (f: IDataObject) => (f.coverSeconds === undefined ? undefined : Math.round(Number(f.coverSeconds) * 1000));

export const operations: Operations = {
	async upload(turn) {
		const f = turn.field<IDataObject>('additionalFields', {});
		const about = { name: text(f.name) as string, altText: text(f.altText) as string, coverMs: coverOf(f) };
		const web = turn.field('fileFrom') === 'web';
		return given(turn, await (web ? fromWeb(turn, turn.field<string>('fileUrl').trim(), 0, about) : upload(turn, turn.field('binaryField'), about)));
	},

	async update(turn) {
		const f = turn.field<IDataObject>('updateFields', {});
		const body: IDataObject = {
			...('altText' in f ? { alt_text: text(f.altText) as string } : {}),
			...(f.name ? { name: text(f.name) as string } : {}),
			...('coverSeconds' in f ? { cover_ms: coverOf(f) } : {}),
		};
		if (!Object.keys(body).length) turn.stop('There is nothing to change', 'Add a field under Update Fields.');
		return given(turn, await turn.call('PATCH', `/media/${turn.id('fileId')}`, { body }));
	},

	async get(turn) {
		const file = await turn.call('GET', `/media/${turn.id('fileId')}`);
		if (!turn.field('download', false)) return given(turn, file);
		const { helpers } = turn.ctx;
		// The link says who may open it, so the key isn't sent along. A stream: a video is too big to hold.
		const bytes = await helpers.httpRequest({ method: 'GET', url: String(file.download_url), encoding: 'stream' });
		return { json: given(turn, file), binary: { [turn.field<string>('outputField')]: await helpers.prepareBinaryData(bytes, String(file.name), String(file.mime)) } };
	},

	async getAll(turn) {
		const { kind } = turn.field<IDataObject>('filters', {});
		const most = turn.field('returnAll', false) ? Infinity : turn.field<number>('limit', 50);
		const files = await pages(turn.ctx, '/media', 'media', { qs: kind ? { kind } : {}, most, itemIndex: turn.i });
		return files.map((file) => given(turn, file));
	},
};
