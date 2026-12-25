import {
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type IHookFunctions,
	type INodeType,
	type INodeTypeDescription,
	type IWebhookFunctions,
	type IWebhookResponseData,
	type JsonObject,
} from 'n8n-workflow';
import { accountsOf, pick } from '../Uplora/helpers/accounts';
import { accountsField } from '../Uplora/helpers/fields';
import { list } from '../Uplora/helpers/values';
import { loadOptions } from '../Uplora/methods/loadOptions';
import { uplora } from '../Uplora/transport/api';
import { fromUplora } from './signature';

/** What's kept with the workflow: the webhook this node added in Uplora, and the last messages it started a run for. */
type Kept = { id?: string; secret?: string; seen?: string[] };

type Webhook = { id: string; url: string; events: string[]; accounts: string[] | null };

/** Uplora sends a message again when it got no answer in time, so the last few are remembered and start nothing twice. */
const SEEN = 50;
/**
 * The same for this server, whatever the workflow. n8n reads and saves a workflow's memory with every message, so two that
 * arrive at once, as from a post on two accounts, would each save it without the other.
 */
const started = new Set<string>();

/** Whether a message started a run before. If not, it's remembered. */
function again(kept: Kept, id: string): boolean {
	if (started.has(id) || kept.seen?.includes(id)) return true;
	started.add(id);
	if (started.size > 1000) started.delete([...started][0]);
	kept.seen = [id, ...(kept.seen ?? [])].slice(0, SEEN);
	return false;
}

const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

/** What the node asks for: the events, and the accounts it's only for. Null is every one, also one connected later. */
async function asked(hook: IHookFunctions): Promise<{ events: string[]; accounts: string[] | null }> {
	const { chosen, why } = pick(list(hook.getNodeParameter('accounts', [])), await accountsOf(hook));
	if (why) throw new NodeOperationError(hook.getNode(), why, { description: 'Choose the accounts from the list again.' });
	return { events: hook.getNodeParameter('events') as string[], accounts: chosen.length ? chosen.map((a) => a.id) : null };
}

export class UploraTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Uplora Trigger',
		name: 'uploraTrigger',
		icon: { light: 'file:../../icons/uplora.svg', dark: 'file:../../icons/uplora.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{ $parameter["events"].join(", ") }}',
		// n8n shows the two nodes as one in its list, with this sentence, so it says what both do.
		description: 'Write and schedule social media posts, and start workflows when one goes live',
		eventTriggerDescription: 'Waiting for something to happen in Uplora',
		defaults: { name: 'Uplora Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'uploraApi', required: true }],
		webhooks: [{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' }],
		properties: [
			{
				displayName: "Use the workspace owner's key, set to Everything. Uplora lets only the owner add webhooks.",
				name: 'notice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Trigger On',
				name: 'events',
				type: 'multiOptions',
				required: true,
				options: [
					{
						name: 'Account Disconnected',
						value: 'account.disconnected',
						description: 'An account was taken out of the workspace',
					},
					{
						name: 'Account Needs Reconnecting',
						value: 'account.needs_reconnect',
						description: "An account stopped accepting Uplora's login",
					},
					{
						name: 'Post Failed',
						value: 'post.failed',
						description: 'A post did not go out on an account, with the reason',
					},
					{
						name: 'Post Published',
						value: 'post.published',
						description: 'A post is live on an account, with its link. Once for each account.',
					},
					{
						name: 'Post Scheduled',
						value: 'post.scheduled',
						description: 'A post was given a time, or moved to another',
					},
				],
				default: ['post.published'],
			},
			accountsField({
				displayName: 'Only for Account Names or IDs',
				description:
					'Leave empty for every account, also ones you connect later. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			}),
		],
	};

	methods = { loadOptions: { getAccounts: loadOptions.getAccounts } };

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const url = this.getNodeWebhookUrl('default');
				const kept = this.getWorkflowStaticData('node') as Kept;
				const { webhooks } = await uplora<{ webhooks: Webhook[] }>(this, 'GET', '/webhooks');
				const here = webhooks.filter((w) => w.url === url);
				if (!here.length) return false;
				const want = await asked(this);
				let found = false;
				for (const w of here) {
					const fits = w.id === kept.id && !!kept.secret && same(w.events, want.events) && same(w.accounts ?? [], want.accounts ?? []);
					if (fits) found = true;
					// One from before, for other events or with a secret nobody has any more: a new one takes its place.
					else await uplora(this, 'DELETE', `/webhooks/${w.id}`);
				}
				return found;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const url = this.getNodeWebhookUrl('default') ?? '';
				if (!/^https:/i.test(url)) {
					throw new NodeOperationError(this.getNode(), 'Uplora can only reach this n8n at a public https address', {
						description: `Its address is ${url} now. On your own server, set N8N_WEBHOOK_URL (WEBHOOK_URL in older versions) to its public https address. On your own computer, a tunnel gives it one.`,
					});
				}
				const { events, accounts } = await asked(this);
				const made = await uplora<{ id: string; secret: string }>(this, 'POST', '/webhooks', { body: { url, events, ...(accounts ? { accounts } : {}) } });
				Object.assign(this.getWorkflowStaticData('node'), { id: made.id, secret: made.secret } satisfies Kept);
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const kept = this.getWorkflowStaticData('node') as Kept;
				if (kept.id) {
					try {
						await uplora(this, 'DELETE', `/webhooks/${kept.id}`);
					} catch (error) {
						// Somebody deleted it in Uplora already, which is what this is for.
						if (error.httpCode !== '404') throw new NodeApiError(this.getNode(), error as JsonObject);
					}
				}
				delete kept.id;
				delete kept.secret;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const kept = this.getWorkflowStaticData('node') as Kept;
		const request = this.getRequestObject();
		if (!fromUplora(this.getHeaderData()['uplora-signature'], request.rawBody, kept.secret)) {
			this.getResponseObject().status(401).send('This message is not signed by Uplora.');
			return { noWebhookResponse: true };
		}
		const message = this.getBodyData();
		// "Send test" in Uplora only asks whether somebody is there.
		if (message.type === 'ping' || again(kept, String(message.id))) return { webhookResponse: 'OK' };
		return { workflowData: [this.helpers.returnJsonArray(message as IDataObject)] };
	}
}
