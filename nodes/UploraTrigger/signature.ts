import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Whether a message comes from Uplora: its signature is made from the exact bytes that arrived and a secret only Uplora and
 * this workflow have. For a day after a secret was changed there are two, one for each.
 */
export function fromUplora(signature: unknown, bytes: Buffer | string | undefined, secret: unknown): boolean {
	if (typeof signature !== 'string' || bytes === undefined || typeof secret !== 'string' || !secret) return false;
	const parts = signature.split(',').map((p) => p.trim().split('='));
	const t = parts.find(([k]) => k === 't')?.[1];
	if (!t) return false;
	const right = createHmac('sha256', secret).update(`${t}.`).update(bytes).digest();
	return parts.some(([k, v]) => {
		if (k !== 'v1' || !/^[0-9a-f]{64}$/i.test(v ?? '')) return false;
		return timingSafeEqual(Buffer.from(v, 'hex'), right);
	});
}
