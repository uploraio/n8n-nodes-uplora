import {
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
} from 'n8n-workflow';
import * as account from './actions/account';
import * as file from './actions/file';
import * as insight from './actions/insight';
import * as openTime from './actions/openTime';
import * as post from './actions/post';
import * as repost from './actions/repost';
import type { Given, Operations } from './actions/types';
import { roundOf, Turn } from './helpers/turn';
import { listSearch } from './methods/listSearch';
import { loadOptions } from './methods/loadOptions';

/*
 * Written in code rather than as a list of requests: one Create is several calls that need each other's answers (the files
 * go up, the accounts are checked, the draft is made and then sent), and none of them may happen twice.
 */

const RESOURCES: Record<string, Operations> = {
	account: account.operations,
	file: file.operations,
	insight: insight.operations,
	openTime: openTime.operations,
	post: post.operations,
	repost: repost.operations,
};

/** A refusal in one text: what happened, and what to do about it. */
function inFull({ message, description }: NodeApiError | NodeOperationError): string {
	if (!description) return message;
	return `${/[.!?]$/.test(message) ? message : `${message}.`} ${description}`;
}

const rowsOf = (given: Given): INodeExecutionData[] => {
	if (Array.isArray(given)) return given.map((json) => ({ json }));
	return 'binary' in given && 'json' in given ? [given as INodeExecutionData] : [{ json: given }];
};

export class Uplora implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Uplora',
		name: 'uplora',
		icon: { light: 'file:../../icons/uplora.svg', dark: 'file:../../icons/uplora.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{ $parameter["operation"] + ": " + $parameter["resource"] }}',
		description: 'Write, check, schedule and follow social media posts with Uplora',
		defaults: { name: 'Uplora' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'uploraApi', required: true }],
		hints: [
			{
				message: 'Running this step posts for real, on every account you chose. While you build, set When to "Save as Draft".',
				type: 'warning',
				location: 'ndv',
				whenToDisplay: 'beforeExecution',
				displayCondition: '={{ $parameter["resource"] === "post" && ["create", "schedule"].includes($parameter["operation"]) && $parameter["when"] === "now" }}',
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Account', value: 'account', description: 'A connected social media account' },
					{ name: 'File', value: 'file', description: 'A picture, video or document in your library' },
					{ name: 'Insight', value: 'insight', description: 'How your accounts are doing' },
					{ name: 'Open Time', value: 'openTime', description: 'A time in your posting plan' },
					{ name: 'Post', value: 'post' },
					{ name: 'Repost', value: 'repost', description: "Somebody's post, shared from your account" },
				],
				default: 'post',
			},
			...account.fields,
			...file.fields,
			...insight.fields,
			...openTime.fields,
			...post.fields,
			...repost.fields,
		],
	};

	methods = { listSearch, loadOptions };

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const out: INodeExecutionData[] = [];
		const round = roundOf(this);
		for (let i = 0; i < this.getInputData().length; i++) {
			try {
				const turn = new Turn(this, i, round);
				const operation = RESOURCES[turn.field<string>('resource')]?.[turn.field<string>('operation')];
				if (!operation) turn.stop('This operation is not in this version of the Uplora node');
				let rows: INodeExecutionData[];
				if (turn.kept.done) rows = rowsOf(turn.kept.done);
				else {
					rows = rowsOf(await operation(turn));
					if (turn.changed) turn.kept.done = rows.map((r) => r.json);
				}
				out.push(...rows.map((r) => ({ ...r, pairedItem: { item: i } })));
			} catch (error) {
				// Uplora's own refusals are n8n's kind already. Anything else becomes one, so the step says which item it was.
				const refusal = error instanceof NodeApiError ? error : new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
				if (!this.continueOnFail()) throw refusal;
				// The next step gets all of it in one text, with where the draft is. Were the error itself on the item, n8n would
				// keep its first line alone, and leave out the fields the item came with.
				out.push({ json: { error: inFull(refusal) }, pairedItem: { item: i } });
			}
		}
		return [out];
	}
}
