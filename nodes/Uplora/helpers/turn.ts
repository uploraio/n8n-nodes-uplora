import { createHash } from 'crypto';
import type { IDataObject, IExecuteFunctions, IHttpRequestMethods } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { uplora, type Asked } from '../transport/api';
import { accountsOf, pick, type Account } from './accounts';
import { list } from './values';

/** What this step already did for one item. */
type Kept = {
	/** The files it put in the library, by where each came from. */
	files?: Record<string, string>;
	/** The draft it made, and where that opens in Uplora. */
	post?: string;
	link?: string;
	/** The execution it began in. One that's run again from the list of executions gets another id. */
	execution?: string;
	/** Its answer, once everything was done. */
	done?: IDataObject[];
};

/** How many rounds of a loop are remembered. A second try comes right after the first, so a few are plenty. */
const ROUNDS_KEPT = 20;

/** Whether an AI agent called the node by itself, outside the workflow's own steps. Older versions of n8n can't say. */
const byAgent = (ctx: IExecuteFunctions) => typeof ctx.isToolExecution === 'function' && ctx.isToolExecution();

/** Which time this step runs in this execution: a loop runs it again and again. */
export const roundOf = (ctx: IExecuteFunctions): number => Number(ctx.getWorkflowDataProxy(0).$runIndex ?? 0);

function keptFor(ctx: IExecuteFunctions, round: number, i: number): Kept {
	// An agent's calls run side by side, and each is a step of its own.
	if (byAgent(ctx)) return {};
	const context = ctx.getContext('node') as { uplora?: Record<string, Record<string, Kept>> };
	const rounds = (context.uplora ??= {});
	for (const r of Object.keys(rounds)) if (Number(r) <= round - ROUNDS_KEPT) delete rounds[r];
	return ((rounds[round] ??= {})[i] ??= {});
}

/**
 * One item's turn in the node.
 *
 * n8n can run a step a second time. Retry On Fail does it after a refusal, and when the first item alone didn't work and the
 * workflow goes on anyway, it starts over with every item. Nobody wants the other posts out twice, so what was done for an item
 * is kept with the execution and not done again, and each call that makes something has a key that's the same on every try.
 */
export class Turn {
	readonly kept: Kept;

	/** Whether this turn changed something in Uplora, so its answer is worth keeping. A question can be asked again. */
	changed = false;

	readonly ctx: IExecuteFunctions;

	readonly i: number;

	private readonly round: number;

	constructor(ctx: IExecuteFunctions, i: number, round: number) {
		this.ctx = ctx;
		this.i = i;
		this.round = round;
		this.kept = keptFor(ctx, round, i);
	}

	field<T>(name: string, fallback?: T): T {
		return this.ctx.getNodeParameter(name, this.i, fallback) as T;
	}

	/** What a field that finds something in a list holds: its id, whichever way it was given. */
	id(name: string): string {
		const id = String(this.ctx.getNodeParameter(name, this.i, '', { extractValue: true }) ?? '').trim();
		if (!id) this.stop('Say which one it is about', 'Choose it from the list, or give its ID.');
		// It goes into an address, where a slash or a question mark would ask for something else.
		return encodeURIComponent(id);
	}

	/** `once` names a call that makes something, like "create", for its key. */
	async call<T = IDataObject>(method: IHttpRequestMethods, path: string, { once, ...asked }: Asked = {}): Promise<T> {
		const answer = await uplora<T>(this.ctx, method, path, { ...asked, once: once && this.key(once, asked.body), itemIndex: this.i });
		if (method !== 'GET' && path !== '/check') this.changed = true;
		return answer;
	}

	/**
	 * What tells this call from every other: this n8n, the workflow, the execution, the step, the round and the item. An agent's
	 * second try is a new round, so there it's told by what it says.
	 */
	private key(call: string, body: unknown): string | undefined {
		const execution = (this.kept.execution ??= this.ctx.getExecutionId());
		if (!execution) return undefined;
		const which = byAgent(this.ctx) ? body : [this.round, this.i];
		const step = [this.ctx.getInstanceId(), this.ctx.getWorkflow().id, execution, this.ctx.getNode().id, call, which];
		return createHash('sha256').update(JSON.stringify(step)).digest('hex');
	}

	/** The accounts chosen in a field. */
	async accounts(value: unknown): Promise<Account[]> {
		const wanted = list(value);
		if (!wanted.length) return [];
		const { chosen, why } = pick(wanted, await accountsOf(this.ctx));
		if (why) this.stop(why, 'Choose from the list again, or use an ID from the operation Get Many of the resource Account.');
		return chosen;
	}

	stop(message: string, description?: string): never {
		throw new NodeOperationError(this.ctx.getNode(), message, { itemIndex: this.i, description });
	}

	/**
	 * A note over the step's output, for what somebody should know about a run that did work. Several with the same `key` are
	 * one line, the summary, until it's opened.
	 */
	note(message: string, key: string, summary: string): void {
		// Not in versions of n8n from before 2025.
		this.ctx.addExecutionHints?.({ message, type: 'warning', location: 'outputPane', group: { key, summary } });
	}
}
