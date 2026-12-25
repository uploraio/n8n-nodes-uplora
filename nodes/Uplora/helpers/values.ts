import type { GenericValue, IDataObject } from 'n8n-workflow';

/*
 * What people put in a field, read as they meant it. An expression can give a list, a date or a number where a person types
 * text, and an AI agent often sends a list as JSON in a text.
 */

const clean = (values: unknown[]): string[] =>
	values
		.flat(Infinity)
		.filter((v) => v !== null && v !== undefined)
		.map((v) => String(v).trim())
		.filter((v) => v !== '');

/** A list as it came, or one written as JSON. Null for plain text. */
function listed(value: unknown): string[] | null {
	if (Array.isArray(value)) return clean(value);
	if (typeof value !== 'string' || !/^\s*\[[\s\S]*\]\s*$/.test(value)) return null;
	try {
		const read: unknown = JSON.parse(value);
		return Array.isArray(read) ? clean(read) : null;
	} catch {
		return null;
	}
}

/** Several short things, like ids or tags, with commas or new lines between. */
export function list(value: unknown): string[] {
	if (value === null || value === undefined) return [];
	return listed(value) ?? clean(String(value).split(/[\n,]/));
}

/** Several web addresses. An address can have commas of its own, so only a space or a comma right before the next one ends it. */
export function addresses(value: unknown): string[] {
	if (value === null || value === undefined) return [];
	return listed(value) ?? clean(String(value).split(/[\s,]+(?=https?:\/\/)/i));
}

/** Several sentences, one on each line. All on one line, they have commas between. */
export function lines(value: unknown): string[] {
	if (value === null || value === undefined) return [];
	const text = String(value);
	return listed(value) ?? clean(text.split(text.trim().includes('\n') ? '\n' : ','));
}

/**
 * A time as Uplora takes it. One picked in n8n has no offset, and Uplora reads it on the workspace's own clock, the one its
 * calendar shows. One from an expression, like {{ $now.plus(2, 'hours') }}, brings its offset along.
 */
export function time(value: unknown): string {
	if (value instanceof Date) return value.toISOString();
	// Seconds or milliseconds since 1970: a number this small would be in 1973 as milliseconds.
	if (typeof value === 'number') return new Date(value < 1e11 ? value * 1000 : value).toISOString();
	if (value && typeof value === 'object' && 'toISO' in value) return String((value as { toISO(): string }).toISO());
	return String(value ?? '').trim();
}

/** The day of a time, YYYY-MM-DD. */
export const day = (value: unknown): string => time(value).slice(0, 10);

/** Words, also when they look like a number to a spreadsheet, like the title 1984. */
export const text = (value: unknown): GenericValue => (typeof value === 'number' ? String(value) : (value as GenericValue));

/** A number, also when it came as text, as everything out of a CSV file does. */
export const number = (value: unknown): GenericValue =>
	typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value)) ? Number(value) : (value as GenericValue);

/** A yes or a no, also written out as a spreadsheet has it. */
export function yesNo(value: unknown): unknown {
	const word = String(value).trim().toLowerCase();
	if (['true', 'yes', '1'].includes(word)) return true;
	if (['false', 'no', '0'].includes(word)) return false;
	return value;
}

/** The first words of a longer text, on one line. */
export function short(text: unknown, most: number): string {
	const line = String(text ?? '').replace(/\s+/g, ' ').trim();
	return line.length > most ? `${line.slice(0, most).replace(/\s+\S*$/, '')}…` : line;
}

/** Without what was left empty, so Uplora only hears about what somebody filled in. No and 0 are answers, and stay. */
export function filled(fields: IDataObject): IDataObject {
	const out: IDataObject = {};
	for (const [key, value] of Object.entries(fields)) {
		if (value === undefined || value === null || value === '') continue;
		if (Array.isArray(value) && !value.length) continue;
		if (typeof value === 'object' && !Array.isArray(value)) {
			const inner = filled(value as IDataObject);
			if (Object.keys(inner).length) out[key] = inner;
			continue;
		}
		out[key] = value;
	}
	return out;
}
