/**
 * New Work's opening conversation is kept with its Work, and leaves with it (founder ruling 2026-12-14, "Yes, keep it all").
 * Real handlers and libraries on a real, fully migrated PostgreSQL; fictional rows. Replaced seams: the session resolver, the
 * beta standing, the R20 ledger seal, and MAIA herself (a stand-in that records the history she is handed).
 * SAFETY. Disabled unless WS_DELETE_DYNAMIC=fictional-only. Refuses a non-loopback database. Run:
 *   WS_DELETE_DYNAMIC=fictional-only DATABASE_URL=postgresql://fictional@127.0.0.1:<port>/<throwaway db> npx jest openingConversation.probe
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { NextRequest } from 'next/server';
import { randomUUID } from 'node:crypto';

(globalThis as any).__probeMember = null as string | null;
(globalThis as any).__asked = [] as unknown[][];
jest.mock('server-only', () => ({}), { virtual: true });
jest.mock('@/lib/cabin/request', () => ({ cabinStore: jest.fn(), cabinMemberFromRequest: jest.fn(), setCabinSessionCookie: jest.fn() }));
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn(async () => (globalThis as any).__probeMember ?? null) }));
jest.mock('@/lib/recovery/r20DeletionLedger', () => ({
  sealR20DeletionLedger: jest.fn(async () => ({ sealed: true })), r20LedgerErrorCode: jest.fn(() => 'R20_LEDGER_FILE_MISSING'),
}));
jest.mock('@/lib/writersStudio/betaAccessServer', () => ({
  ...(jest.requireActual('@/lib/writersStudio/betaAccessServer') as object),
  writersStudioStanding: jest.fn(async () => ({ admitted: true, plan: 'pro', basis: 'active_beta_tester' })),
}));
jest.mock('@/lib/manuscript/ask/askReader', () => ({
  ...(jest.requireActual('@/lib/manuscript/ask/askReader') as object),
  askMaia: jest.fn(async (...args: unknown[]) => {
    (globalThis as any).__asked.push(args);
    const n = (globalThis as any).__asked.length;
    return { ok: true, answer: `Stand-in reply ${n}. What does the lamp want?`, seen: 'x', seenForQuotes: 'x',
      provenance: { provider: 'stand-in', model: 'stand-in', promptHash: 'h', askerVersion: 'v', answeredAt: new Date().toISOString() } };
  }),
}));

import { POST as arrivalPost } from '@/app/api/sovereign/writers-studio/arrival/route';
import { POST as startWriting } from '@/app/api/sovereign/living-works/[id]/start-writing/route';
import { POST as keepPost, DELETE as openingDelete } from '@/app/api/sovereign/manuscripts/[id]/opening-conversation/route';
import { GET as askGet, POST as askPost } from '@/app/api/sovereign/manuscripts/[id]/ask/route';
import { DELETE as deleteWorkRoute, PATCH as patchWork } from '@/app/api/sovereign/living-works/[id]/route';
import { OPENING_NOTES } from '@/lib/writersStudio/openingConversationStore';
import { DELETE as deleteManuscriptRoute } from '@/app/api/sovereign/manuscripts/[id]/route';
import { closePool, query } from '@/lib/db/postgres';
import { historyBefore } from '@/lib/writersStudio/openingHistory';

const suite = process.env.WS_DELETE_DYNAMIC === 'fictional-only' ? describe : describe.skip;
jest.setTimeout(60_000);

const as = (id: string | null) => { (globalThis as any).__probeMember = id; };
const req = (path: string, method: string, body?: unknown) => new NextRequest(`http://localhost${path}`, {
  method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
} as never);
const on = (id: string) => ({ params: Promise.resolve({ id }) });
type Exchange = { words: string; reply: string; receipt: string };
const SAID = ['A fictional keeper who stops lighting the lamp.', 'Because no one came home.', 'The sea kept the list.'];

async function member() {
  const id = randomUUID();
  await query(`INSERT INTO members (id, email, username, passkey, password_hash) VALUES ($1, $2, $3, $3, 'fictional')`, [id, `${id}@example.test`, `probe_${id.slice(0, 8)}`]);
  return id;
}
async function newWork(memberId: string) {
  const workId = (await query<{ id: string }>(`INSERT INTO living_works (member_id, title) VALUES ($1, 'A fictional Work') RETURNING id`, [memberId])).rows[0]!.id;
  const res = await startWriting(req(`/w`, 'POST', {}), on(workId));
  const body = await res.json() as any;
  expect(res.status).toBeLessThan(300);
  return { workId, manuscriptId: (body.manuscriptId ?? body.manuscript?.id ?? body.id) as string };
}
/** Talk through the real arrival route, as the page does. */
async function talk(openingId: string, said = SAID, extra: { speaker: 'author' | 'maia'; body: string }[] = []): Promise<Exchange[]> {
  const out: Exchange[] = [];
  for (const words of said) {
    const res = await arrivalPost(req('/arrival', 'POST', { answer: words, history: [...historyBefore(out, out.length), ...extra], sanctuary: false,
      opening: { id: openingId, seq: out.length, previous: out[out.length - 1]?.receipt ?? null } }));
    const b = await res.json() as any;
    expect(typeof b.receipt).toBe('string');
    out.push({ words, reply: b.reply, receipt: b.receipt });
  }
  return out;
}
const keep = async (manuscriptId: string, openingId: string, exchanges: unknown, posture: object = { sanctuary: false }) => {
  const res = await keepPost(req('/o', 'POST', { openingId, exchanges, ...posture }), on(manuscriptId));
  return { status: res.status, body: await res.json() as any };
};
const turnsOf = async (memberId: string) => (await query<{ speaker: string; body: string }>(
  `SELECT u.speaker, u.body FROM ask_turns u JOIN ask_threads t ON t.id = u.thread_id WHERE t.member_id = $1 ORDER BY t.id, u.turn_index`, [memberId])).rows;
const threads = async (memberId: string) => (await query(`SELECT id FROM ask_threads WHERE member_id = $1`, [memberId])).rows.length;
/* A tombstone holds nothing of what was said: the thread's id (a hash of member and opening), its kind, and a manifest whose
   note is one of the fixed sentences below. Every column of both rows is checked for any word the writer or MAIA said. */
const STATIC_NOTES = [
  'Writer manuscript custody ended by verified member request',
];
const tombstoned = async (id: string) => {
  const rows = (await query<{ t: unknown; m: unknown; note: string | null }>(
    `SELECT row_to_json(p) AS t, row_to_json(d) AS m, d.note FROM provenance_tombstones p JOIN deletion_manifests d ON d.id = p.manifest_id
      WHERE p.object_kind = 'ask_threads' AND p.object_id = $1`, [id])).rows;
  if (rows.length !== 1) return false;
  const all = JSON.stringify(rows[0]).toLowerCase();
  for (const words of [...SAID, 'stand-in', 'fictional']) expect(all).not.toContain(words.toLowerCase().slice(0, 12));
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  expect([...STATIC_NOTES, ...OPENING_NOTES]).toContain(rows[0]!.note);
  return true;
};

suite('New Work · the conversation stays with the Work', () => {
  let me: string; let workId: string; let manuscriptId: string; let openingId: string;
  beforeAll(() => {
    const host = new URL(process.env.DATABASE_URL ?? '').hostname;
    if (host !== '127.0.0.1' && host !== 'localhost') throw new Error('refusing a non-loopback database');
    process.env.JWT_SECRET = 'fictional-probe-secret-'.repeat(3);
  });
  beforeEach(async () => {
    (globalThis as any).__asked.length = 0;
    me = await member(); as(me); openingId = randomUUID();
    ({ workId, manuscriptId } = await newWork(me));
  });
  afterAll(async () => { await closePool(); });

  it('keeps both sides, in order; the writer sees it marked as theirs to delete, without raw provenance; MAIA is handed it next time', async () => {
    const said = await talk(openingId);
    expect(await threads(me)).toBe(0); // nothing is stored while they talk
    const kept = await keep(manuscriptId, openingId, said);
    expect(kept.status).toBe(200);
    expect((await turnsOf(me)).map((t) => t.body)).toEqual(said.flatMap((x) => [x.words, x.reply]));
    const seen = await (await askGet(req(`/a?thread=${kept.body.threadId}`, 'GET'), on(manuscriptId))).json() as any;
    expect(seen.thread.opening).toBe(true);
    expect(seen.thread.turns).toHaveLength(6);
    expect(JSON.stringify(seen)).not.toMatch(/promptHash|livingWorkId/);
    (globalThis as any).__asked.length = 0;
    const next = await askPost(req('/a', 'POST', { threadId: kept.body.threadId, question: 'Where were we?', sanctuary: false }), on(manuscriptId));
    expect(next.status).toBe(200);
    const handed = JSON.stringify((globalThis as any).__asked[0]);
    for (const x of said) { expect(handed).toContain(x.words); expect(handed).toContain(x.reply); }
  });

  it('a retry, even two at once, keeps it once', async () => {
    const said = await talk(openingId);
    const [a, b] = await Promise.all([keep(manuscriptId, openingId, said), keep(manuscriptId, openingId, said)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body.threadId).toBe(b.body.threadId);
    expect((await turnsOf(me)).length).toBe(6);
  });

  it('Sanctuary, or an unreadable setting, at the save keeps nothing, even with genuine receipts', async () => {
    const said = await talk(openingId);
    expect((await keep(manuscriptId, openingId, said, { sanctuary: true })).body).toEqual({ refusal: 'sanctuary_not_kept' });
    expect((await keep(manuscriptId, openingId, said, {})).body).toEqual({ refusal: 'posture_undeclared' });
    await query(`INSERT INTO member_settings (member_id, default_memory_mode) VALUES ($1, 'sanctuary')`, [me]);
    expect((await keep(manuscriptId, openingId, said, { sanctuary: 'no_live_settings' })).body).toEqual({ refusal: 'sanctuary_not_kept' });
    expect(await threads(me)).toBe(0);
  });

  it('refuses anything that is not exactly what was said, in order, by this writer, in this opening', async () => {
    const said = await talk(openingId);
    const [a, b, c] = said as [Exchange, Exchange, Exchange];
    const bad: Record<string, unknown> = {
      'changed words': [{ ...a, words: a.words + '!' }, b, c], 'changed reply': [{ ...a, reply: 'I promise.' }, b, c],
      'a gap': [a, c], 'reordered': [b, a, c], 'missing the start': [b, c], 'a repeat': [a, a], 'a broken receipt': [{ ...a, receipt: a.receipt.slice(0, -3) + 'AAA' }, b, c],
    };
    for (const [why, list] of Object.entries(bad)) expect({ why, status: (await keep(manuscriptId, openingId, list)).status }).toEqual({ why, status: 422 });
    expect((await keep(manuscriptId, randomUUID(), said)).status).toBe(422);
    const other = await member(); as(other);
    const theirs = await newWork(other);
    expect((await keep(theirs.manuscriptId, openingId, said)).status).toBe(422);
    expect((await keep(manuscriptId, openingId, said)).status).toBe(422);
    expect(await threads(me) + await threads(other)).toBe(0);
  });

  it('a reply MAIA gave after being handed a Sanctuary turn cannot be kept, even with a genuine receipt', async () => {
    const said = await talk(openingId, SAID.slice(0, 2), [{ speaker: 'author', body: 'A fictional secret said in Sanctuary.' }]);
    expect((await keep(manuscriptId, openingId, said)).status).toBe(422);
    expect(await threads(me)).toBe(0);
  });

  it('the inspiration line carried from New Work is kept only in Ordinary, asked again by the server', async () => {
    const purpose = async () => (await query<{ purpose: string | null }>(`SELECT purpose FROM living_works WHERE id = $1`, [workId])).rows[0]!.purpose;
    const patch = async (body: object) => (await patchWork(req('/w', 'PATCH', body), on(workId))).status;
    expect(await patch({ purpose: 'A fictional secret said in Sanctuary.', carriedFrom: 'opening', sanctuary: true })).toBe(409);
    expect(await patch({ purpose: 'A fictional secret said in Sanctuary.', carriedFrom: 'opening' })).toBe(409); // undeclared
    expect(await purpose()).toBeNull();
    expect(await patch({ purpose: SAID[0], carriedFrom: 'opening', sanctuary: false })).toBe(200);
    expect(await purpose()).toBe(SAID[0]);
    // The writer typing it themselves (Work inspiration) is their own act and is not asked.
    expect(await patch({ purpose: null })).toBe(200);
  });

  it('never into another writer’s Work', async () => {
    const other = await member(); as(other);
    const said = await talk(openingId);
    expect((await keep(manuscriptId, openingId, said)).status).toBe(404);
    expect(await threads(other)).toBe(0);
  });

  it('the writer deletes it: gone, the writing stays, another writer cannot, an ordinary conversation is not touched, a late retry cannot bring it back', async () => {
    const said = await talk(openingId);
    const id = (await keep(manuscriptId, openingId, said)).body.threadId as string;
    const ordinary = await (await askPost(req('/a', 'POST', { anchor: { on: 'work' }, question: 'A later talk.', sanctuary: false }), on(manuscriptId))).json() as any;
    const del = async (thread: string) => (await openingDelete(req(`/o?thread=${thread}`, 'DELETE'), on(manuscriptId))).status;
    as(await member()); expect(await del(id)).toBe(404);
    as(me);
    if (ordinary.threadId) expect(await del(ordinary.threadId)).toBe(404);
    expect(await del(id)).toBe(200);
    expect((await turnsOf(me)).some((t) => said.some((x) => x.words === t.body))).toBe(false);
    expect((await query(`SELECT 1 FROM member_manuscripts WHERE id = $1`, [manuscriptId])).rows).toHaveLength(1);
    expect(await tombstoned(id)).toBe(true);
    expect((await keep(manuscriptId, openingId, said)).status).toBe(410);
    expect(await threads(me)).toBe(1);
  });

  it('removing the Work leaves no opening turn behind, keeps the writing, and is tombstoned', async () => {
    const said = await talk(openingId);
    const id = (await keep(manuscriptId, openingId, said)).body.threadId as string;
    // They went on talking in it: what was added goes too.
    await askPost(req('/a', 'POST', { threadId: id, question: 'And the sea?', sanctuary: false }), on(manuscriptId));
    expect((await turnsOf(me)).length).toBe(8);
    expect((await deleteWorkRoute(req('/w', 'DELETE'), on(workId))).status).toBe(200);
    expect(await turnsOf(me)).toEqual([]);
    expect((await query(`SELECT 1 FROM member_manuscripts WHERE id = $1`, [manuscriptId])).rows).toHaveLength(1);
    expect(await tombstoned(id)).toBe(true);
  });

  it('deleting the writing leaves no opening turn behind', async () => {
    await keep(manuscriptId, openingId, await talk(openingId));
    expect((await turnsOf(me)).length).toBe(6);
    const ids = (await query<{ id: string }>(`SELECT id FROM ask_threads WHERE member_id = $1`, [me])).rows.map((r) => r.id);
    expect(ids).toHaveLength(1);
    const res = await deleteManuscriptRoute(req('/m', 'DELETE'), on(manuscriptId));
    expect(res.status).toBe(200);
    expect(await turnsOf(me)).toEqual([]);
    expect(await tombstoned(ids[0]!)).toBe(true); // named, not only cascaded: a restore removes it again
  });
});
