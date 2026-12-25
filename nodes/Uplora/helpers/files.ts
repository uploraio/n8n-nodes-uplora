import type { IDataObject, IHttpRequestOptions } from 'n8n-workflow';
import { BINARY_ENCODING, NodeApiError } from 'n8n-workflow';
import { pause } from '../transport/api';
import type { Turn } from './turn';
import { addresses, lines, list } from './values';

/** The kinds of files Uplora takes. One n8n calls something else is told by its name. */
const KNOWN = /^(image\/(jpeg|png|webp)|video\/(mp4|quicktime)|application\/(pdf|msword|vnd\.[\w.-]+))$/;

const TRIES = 3;

/** How many links are asked for at a time. They last an hour, so not all of a big file's at once. */
const LINKS = 10;

/** A file's bytes, cut to the size its parts are sent in, however they come. */
export async function* cut(bytes: AsyncIterable<Buffer> | Iterable<Buffer>, size: number): AsyncGenerator<Buffer> {
	let held: Buffer[] = [];
	let have = 0;
	for await (let chunk of bytes) {
		while (have + chunk.length >= size) {
			const take = size - have;
			yield Buffer.concat([...held, chunk.subarray(0, take)]);
			held = [];
			have = 0;
			chunk = chunk.subarray(take);
		}
		if (chunk.length) {
			held.push(chunk);
			have += chunk.length;
		}
	}
	if (have) yield Buffer.concat(held);
}

/** Sends one part to its link. The link itself says who may send it, so the key stays out of it. */
async function put(turn: Turn, url: string, part: Buffer, mime: string): Promise<void> {
	const request: IHttpRequestOptions = {
		method: 'PUT',
		url,
		body: part,
		headers: { 'Content-Type': mime },
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	};
	for (let tries = 1; ; tries++) {
		let why: string;
		try {
			const { statusCode } = await turn.ctx.helpers.httpRequest(request);
			if (statusCode < 300) return;
			why = `HTTP ${statusCode}`;
		} catch (error) {
			why = (error as Error).message;
		}
		if (tries === TRIES) {
			throw new NodeApiError(turn.ctx.getNode(), { message: why }, {
				message: 'The file did not get to Uplora',
				description: `The connection broke off while it was sent. Run the step again. (${why})`,
				itemIndex: turn.i,
			});
		}
		await pause(turn.ctx, tries * 2);
	}
}

export type About = { name?: string; altText?: string; coverMs?: number };

const about = ({ name, altText, coverMs }: About): IDataObject => ({
	...(name ? { name } : {}),
	...(altText ? { alt_text: altText } : {}),
	...(coverMs === undefined ? {} : { cover_ms: coverMs }),
});

/** Puts a file from an item of this workflow in the library, however big: it goes up a part at a time and is never held whole. */
export async function upload(turn: Turn, field: string, more: About = {}): Promise<IDataObject> {
	const { helpers } = turn.ctx;
	const file = helpers.assertBinaryData(turn.i, field);
	const inline = file.id ? null : Buffer.from(file.data, BINARY_ENCODING);
	const size = inline ? inline.length : (await helpers.getBinaryMetadata(file.id!)).fileSize;
	const mime = KNOWN.test(file.mimeType) ? file.mimeType : undefined;
	const name = more.name || file.fileName || [field, file.fileExtension].filter(Boolean).join('.');

	const up = await turn.call('POST', '/uploads', { body: { name, size_bytes: size, ...(mime ? { mime } : {}) }, safe: true });
	const path = `/uploads/${up.id as string}`;
	// The same file sent before and broken off goes on where it stopped.
	const there = new Set(up.parts_done as number[]);
	const links = { ...(up.part_urls as Record<string, string>) };
	if (!up.stored) {
		const count = up.part_count as number;
		const bytes = inline ? [inline] : ((await helpers.getBinaryStream(file.id!)) as AsyncIterable<Buffer>);
		let n = 0;
		for await (const part of cut(bytes, up.part_size as number)) {
			n++;
			if (there.has(n)) continue;
			if (!links[n]) {
				const parts = Array.from({ length: Math.min(LINKS, count - n + 1) }, (_, k) => n + k).filter((k) => !there.has(k));
				Object.assign(links, (await turn.call('POST', `${path}/parts`, { body: { parts }, safe: true })).part_urls);
			}
			await put(turn, links[n], part, mime ?? 'application/octet-stream');
		}
	}
	const { alt_text, cover_ms } = about(more);
	return await turn.call('POST', `${path}/complete`, { body: { ...(alt_text ? { alt_text } : {}), ...(cover_ms === undefined ? {} : { cover_ms }) } });
}

/** Has Uplora fetch a file from its web address into the library. */
export function fromWeb(turn: Turn, url: string, n: number, more: About = {}): Promise<IDataObject> {
	return turn.call('POST', '/media/import', { body: { url, ...about(more) }, once: `import ${n}` });
}

/** The files a post is made with, by their ids in the library, in order. New ones are put there first. */
export async function filesFor(turn: Turn, altText: unknown): Promise<string[]> {
	const from = turn.field<string>('filesFrom', 'none');
	if (from === 'library') return list(turn.field('fileIds'));
	if (from !== 'binary' && from !== 'web') return [];

	const alts = lines(altText);
	const binary = turn.ctx.getInputData()[turn.i].binary ?? {};
	const named = from === 'web' ? addresses(turn.field('fileUrls')) : list(turn.field('binaryFields'));
	const wanted = named.length || from === 'web' ? named : Object.keys(binary);
	if (!wanted.length) {
		if (from === 'web') turn.stop('There is no web address to take a file from', 'Add one under Web Addresses, or set Files From to None.');
		turn.stop('The step before gave no file', 'This item has no binary data. Check that the step before puts the file there, or set Files From to None.');
	}
	const kept = (turn.kept.files ??= {});
	const ids: string[] = [];
	for (const [n, what] of wanted.entries()) {
		// A try before may have sent it already: a big video isn't sent twice, and doesn't stand in the library twice.
		const key = `${n} ${what}`;
		kept[key] ??= String((await (from === 'web' ? fromWeb(turn, what, n, { altText: alts[n] }) : upload(turn, what, { altText: alts[n] }))).id);
		ids.push(kept[key]);
	}
	return ids;
}

/** One file, as the simplified answer shows it. */
export const simpleFile = (f: IDataObject): IDataObject => ({
	id: f.id,
	kind: f.kind,
	name: f.name,
	mime: f.mime,
	size_bytes: f.size_bytes,
	width: f.width,
	height: f.height,
	duration_ms: f.duration_ms,
	alt_text: f.alt_text,
	created_at: f.created_at,
});
