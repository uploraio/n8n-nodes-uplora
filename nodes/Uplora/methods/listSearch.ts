import type { IDataObject, ILoadOptionsFunctions, INodeListSearchResult } from 'n8n-workflow';
import { short } from '../helpers/values';
import { uplora } from '../transport/api';

/** The posts each operation can do something with, so the list doesn't offer the others. The rest see them all. */
const FITS: Record<string, string> = {
	delete: 'draft,in_review,changes_requested,approved,scheduled,failed',
	deleteLive: 'published',
	editLive: 'published',
	insights: 'published',
	reschedule: 'scheduled',
	retry: 'failed,published',
	review: 'draft,changes_requested',
	schedule: 'draft,in_review,changes_requested,approved',
	unschedule: 'scheduled',
	update: 'draft,in_review,changes_requested,approved',
};

const STATUS: Record<string, string> = {
	draft: 'Draft',
	in_review: 'In review',
	changes_requested: 'Changes requested',
	approved: 'Approved',
	scheduled: 'Scheduled',
	publishing: 'Posting',
	published: 'Published',
	failed: 'Failed',
};

async function searchPosts(this: ILoadOptionsFunctions, filter?: string, cursor?: string): Promise<INodeListSearchResult> {
	const status = FITS[String(this.getCurrentNodeParameter('operation'))];
	const qs = { limit: 50, ...(filter ? { search: filter } : {}), ...(status ? { status } : {}), ...(cursor ? { cursor } : {}) };
	const { posts, next_cursor } = await uplora<{ posts: IDataObject[]; next_cursor: string | null }>(this, 'GET', '/posts', { qs });
	return {
		results: posts.map((p) => {
			const on = String(p.scheduled_at ?? p.updated_at).slice(0, 10);
			return { name: `${short(p.caption, 60) || 'No caption'} (${STATUS[p.status as string] ?? p.status}, ${on})`, value: p.id as string, url: `https://uplora.io/app/posts/${p.id as string}` };
		}),
		paginationToken: next_cursor ?? undefined,
	};
}

async function searchFiles(this: ILoadOptionsFunctions, _filter?: string, cursor?: string): Promise<INodeListSearchResult> {
	const { media, next_cursor } = await uplora<{ media: IDataObject[]; next_cursor: string | null }>(this, 'GET', '/media', { qs: { limit: 50, ...(cursor ? { cursor } : {}) } });
	return { results: media.map((f) => ({ name: f.name as string, value: f.id as string })), paginationToken: next_cursor ?? undefined };
}

/** The reposts that can still be moved or cancelled. */
async function searchReposts(this: ILoadOptionsFunctions): Promise<INodeListSearchResult> {
	const { reposts } = await uplora<{ reposts: IDataObject[] }>(this, 'GET', '/reposts');
	return {
		results: reposts
			.filter((r) => r.status === 'scheduled')
			.map((r) => ({ name: `${short((r.post as IDataObject).text, 60) || (r.post as IDataObject).url} (${r.account as string}, ${r.at_local as string})`, value: r.id as string })),
	};
}

export const listSearch = { searchFiles, searchPosts, searchReposts };
