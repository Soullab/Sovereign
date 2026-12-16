/** @jest-environment jsdom */
/**
 * MAIA's column in Write, at rest (founder 2026-12-14): "She should recognize where the writer is. She should never make the writer
 * manage context that the application already knows." MAIA, one line, one box; everything else waits behind •••.
 * Fictional Work, mocked transport. NOT a live MAIA witness.
 */
import React, { act } from 'react';
import fs from 'fs';
import path from 'path';
import { createRoot, type Root } from 'react-dom/client';

const threadsOn = jest.fn(); const loadThread = jest.fn(); const ask = jest.fn(); const getReadScope = jest.fn();
jest.mock('@/lib/writersStudio/askClient', () => ({
  threadsOn: (...a: unknown[]) => threadsOn(...a), loadThread: (...a: unknown[]) => loadThread(...a), ask: (...a: unknown[]) => ask(...a),
  askLivingWork: jest.fn(), loadLivingWorkAskThread: jest.fn(), threadsOnLivingWorkAsk: jest.fn(),
}));
jest.mock('@/lib/writersStudio/readScopeClient', () => ({ getReadScope: (...a: unknown[]) => getReadScope(...a), setReadScope: jest.fn() }));
jest.mock('@/lib/sanctuary/currentClientPosture', () => ({
  readCurrentSanctuaryPosture: () => ({ resolved: true, sanctuary: false }), declaredSanctuaryPosture: () => ({ sanctuary: false }),
}));
jest.mock('@/app/writers-studio/canvas/SessionPostureChoice', () => ({ __esModule: true, default: () => null }));
jest.mock('@/app/writers-studio/canvas/SettledDecisions', () => ({ __esModule: true, default: () => React.createElement('i', { 'data-settled': 'true' }) }));
jest.mock('@/app/writers-studio/useMemberIdentity', () => ({ useMemberIdentity: () => ({ phase: 'ready', memberId: 'fictional-member' }) }));
jest.mock('@/app/writers-studio/useManuscriptKeeps', () => ({ useManuscriptKeeps: () => ({ keeps: [] }) }));

import WorkConversation from '@/app/writers-studio/canvas/WorkConversation';
import { companionDecision, resumeDecision } from '@/lib/writersStudio/observationDialogueResume';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root; let el: HTMLDivElement;
beforeEach(() => {
  [threadsOn, loadThread, ask, getReadScope].forEach((m) => m.mockReset());
  getReadScope.mockResolvedValue(null); threadsOn.mockResolvedValue({ kind: 'threads', threads: [] });
  el = document.createElement('div'); document.body.append(el); root = createRoot(el);
});
afterEach(() => { act(() => root.unmount()); el.remove(); });
const mount = async (over: Record<string, unknown> = {}) => {
  await act(async () => { root.render(React.createElement(WorkConversation, {
    work: { id: 'w1', title: 'The Lamp Room' }, manuscriptId: 'm1', sectionId: 's1', companion: true, onClose: () => {}, ...over } as never)); });
  await act(async () => { await Promise.resolve(); });
};
const box = () => el.querySelector('textarea')!;
const type = async (words: string) => { await act(async () => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box(), words);
  box().dispatchEvent(new Event('input', { bubbles: true }));
}); };
const turn = (index: number, speaker: string, body: string) => ({ index, speaker, body });
const A = { id: 'old', openedAt: '2026-11-01T00:00:00Z', lastAt: '2026-11-02T00:00:00Z', turnCount: 2, opening: 'An old question' };
const B = { id: 'new', openedAt: '2026-10-01T00:00:00Z', lastAt: '2026-12-01T00:00:00Z', turnCount: 2, opening: 'A newer question' };

test('⭐ at rest she says one line and offers one box: no instruction, no button, no status', async () => {
  await mount();
  expect(el.textContent).toBe('I’m here when you need me.');
  expect(box().placeholder).toBe('Talk with MAIA…');
  expect(el.querySelectorAll('button')).toHaveLength(0);
});

test('⭐ the first thing typed is sent about the section the writer is already in', async () => {
  ask.mockResolvedValue({ ok: true, threadId: 't1', thread: { turns: [turn(0, 'author', 'Is the grave too much?'), turn(1, 'maia', 'It earns its place.')] }, read: [] });
  await mount(); await type('Is the grave too much?');
  await act(async () => { [...el.querySelectorAll('button')].find((b) => b.textContent === 'Send')!.click(); });
  expect(ask).toHaveBeenCalledTimes(1);
  expect(ask.mock.calls[0][0]).toMatchObject({ manuscriptId: 'm1', sectionId: 's1', question: 'Is the grave too much?' });
  expect(el.textContent).toContain('It earns its place.');
  expect(el.textContent).not.toContain('I’m here when you need me.');
});

test('moving to another section keeps the conversation and the unsent words', async () => {
  await mount(); await type('half a thought');
  await mount({ sectionId: 's2' });
  expect(box().value).toBe('half a thought');
  expect(threadsOn).toHaveBeenCalledTimes(1);
});

test('with several conversations, the latest simply continues; the others wait behind •••', async () => {
  threadsOn.mockResolvedValue({ kind: 'threads', threads: [A, B] });
  loadThread.mockResolvedValue({ turns: [turn(0, 'author', 'A newer question'), turn(1, 'maia', 'Yes.')] });
  await mount();
  expect(loadThread).toHaveBeenCalledWith('m1', 'new');
  expect(el.querySelector('[data-other-conversations]')).toBeNull();
  expect(el.textContent).not.toMatch(/Choose one/);
  await mount({ more: true });
  expect([...el.querySelectorAll('[data-other-conversations] [data-resume]')].map((b) => b.getAttribute('data-resume'))).toEqual(['old']);
});

test('a lookup that failed still says so and still blocks sending: unknown is never rounded to none', async () => {
  threadsOn.mockResolvedValue({ kind: 'unavailable', reason: 'x' });
  await mount();
  expect(el.querySelector('[data-discovery="unavailable"]')).not.toBeNull();
  expect(el.textContent).not.toContain('I’m here when you need me.');
  await type('hello');
  expect(box().getAttribute('data-send-mode')).toBe('blocked:unavailable');
});

test('an ACTIVE reading permission keeps its one-line Stop once they are talking', async () => {
  getReadScope.mockResolvedValue({ level: 'work' });
  threadsOn.mockResolvedValue({ kind: 'threads', threads: [B] });
  loadThread.mockResolvedValue({ turns: [turn(0, 'author', 'q'), turn(1, 'maia', 'a')] });
  await mount();
  expect([...el.querySelectorAll('button')].map((b) => b.textContent)).toContain('Stop sharing');
});

test('other rooms keep their own rule: several conversations are still the writer’s choice there', () => {
  const d = { kind: 'threads' as const, threads: [A, B] };
  expect(resumeDecision(d).kind).toBe('choose');
  expect(companionDecision(d)).toEqual({ kind: 'resume', threadId: 'new' });
});

test('⭐ the Write column never instructs the writer or contradicts itself again', () => {
  const view = fs.readFileSync(path.join(process.cwd(), 'app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx'), 'utf8');
  for (const gone of ['Choose a chapter or section at left', 'In relation to this writing place', 'I’m with this exact place now',
    'workStudioCopy.orient', 'WHAT_NEXT_LABEL', 'support follows your attention']) expect(view).not.toContain(gone);
  const beforeMore = view.slice(view.indexOf('const writeMaia = props.work ? ('), view.indexOf('data-maia-more={'));
  for (const held of ['CoverageLine', 'StudioFirstPageMaia', 'maiaRelationshipCard', 'returnOffer']) expect(beforeMore).not.toContain(held);
});

test('Develop and Review follow the same rule, and the conversation belongs to one Work', () => {
  const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf8');
  const develop = read('app/dev/writers-studio-pc3-live/P4R1DevelopView.tsx');
  const review = read('app/dev/writers-studio-pc3-live/P4R1ReviewController.tsx');
  expect(develop).not.toContain('WHAT_NEXT_LABEL');
  expect(develop).not.toContain('Editorial companion');
  expect(develop).toContain('key={`develop-stage-conversation:${props.work.id}`}');
  expect(develop).toMatch(/key=\{`\$\{props\.work\.id\}:/);
  expect(develop).toMatch(/stageReading\.status === 'idle' && !maiaMoreOpen \? null/);
  for (const gone of ['I’ll stay with what has already been read here', 'not an automatic reread', 'In relation to Review']) expect(review).not.toContain(gone);
});
