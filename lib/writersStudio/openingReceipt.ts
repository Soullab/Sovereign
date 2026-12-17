/**
 * New Work's opening conversation — the server's receipt for one Ordinary exchange (founder ruling 2026-12-14: in Ordinary
 * the conversation stays with the Work; Sanctuary keeps nothing).
 *
 * The Work does not exist while the writer and MAIA first talk, so the browser holds the exchanges until it does. The server
 * therefore does not trust what comes back: an exchange is kept only with the receipt it was given when MAIA answered. A receipt
 * is made only for a request that DECLARED Ordinary, so words said in Sanctuary cannot be kept even by a faulty page, and no
 * one can save a reply MAIA never gave.
 *
 * AES-256-GCM, like lib/listening/mediaTicket.ts: opaque, so the browser is never given the model or prompt hash (R20 decision 3).
 * It is bound to the member, the opening, the exchange's place, the receipt before it, the history MAIA was handed and both
 * texts, and it expires.
 * No secret configured → no receipt, and nothing can be kept (fail closed; the conversation itself still works).
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const OPENING_RECEIPT_TTL_MS = 72 * 60 * 60 * 1000;
export const OPENING_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const MAX_OPENING_RECEIPT_CHARS = 16000;
const AAD = Buffer.from('soullab-opening-exchange-v1');
const MIN_SECRET_LENGTH = 32;

export interface OpeningPlace { openingId: string; seq: number; previous: string | null }
interface Claims { m: string; o: string; n: number; b: string | null; h: string; w: string; r: string; p: unknown; e: number }
type History = readonly { speaker: string; body: string }[];

const digest = (text: string) => createHash('sha256').update(text, 'utf8').digest('base64url');
/* What MAIA was handed. Bound so a page cannot hand her Sanctuary turns and keep the answer: the save rebuilds it from the kept exchanges. */
const historyDigest = (history: History) => digest(JSON.stringify(history.map((t) => [t.speaker, t.body])));
const same = (a: string, b: string) => {
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
function key(): Buffer | null {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < MIN_SECRET_LENGTH) return null;
  return createHash('sha256').update(`soullab-opening-exchange-v1:${secret}`).digest();
}

export function issueOpeningReceipt(
  input: OpeningPlace & { memberId: string; history: History; words: string; reply: string; provenance: unknown }, now = Date.now(),
): string | null {
  const k = key();
  if (!k) return null;
  const claims: Claims = {
    m: input.memberId, o: input.openingId, n: input.seq, b: input.previous === null ? null : digest(input.previous), h: historyDigest(input.history),
    w: digest(input.words), r: digest(input.reply), p: input.provenance, e: now + OPENING_RECEIPT_TTL_MS,
  };
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', k, iv);
  cipher.setAAD(AAD);
  const body = Buffer.concat([cipher.update(JSON.stringify(claims), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, body, cipher.getAuthTag()]).toString('base64url');
}

/** The provenance of a genuine exchange in exactly this place, or null. Never says which check failed. */
export function readOpeningReceipt(
  receipt: string, at: OpeningPlace & { memberId: string; history: History; words: string; reply: string }, now = Date.now(),
): { provenance: unknown } | null {
  const k = key();
  if (!k || receipt.length > MAX_OPENING_RECEIPT_CHARS) return null;
  const raw = Buffer.from(receipt, 'base64url');
  if (raw.length < 12 + 16 + 1) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', k, raw.subarray(0, 12), { authTagLength: 16 });
    decipher.setAAD(AAD);
    decipher.setAuthTag(raw.subarray(raw.length - 16));
    const c = JSON.parse(Buffer.concat([decipher.update(raw.subarray(12, raw.length - 16)), decipher.final()]).toString('utf8')) as Claims;
    const before = at.previous === null ? null : digest(at.previous);
    if (c.m !== at.memberId || c.o !== at.openingId || c.n !== at.seq || c.b !== before || !(c.e > now)) return null;
    if (!same(c.w, digest(at.words)) || !same(c.r, digest(at.reply)) || !same(c.h, historyDigest(at.history))) return null;
    return { provenance: c.p };
  } catch {
    return null;
  }
}
