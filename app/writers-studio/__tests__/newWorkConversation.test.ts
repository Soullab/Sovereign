/**
 * Founder acceptance 2026-12-14: New Work (a writer who already has Works) is a conversation with MAIA, not a one-line
 * form that opens Write. One question at a time, no question limit, nothing opens Write until the writer chooses to,
 * "Just let me write" still skips. "I'm ready to begin" goes straight to the page (no closing form), handing over the whole
 * Ordinary conversation to be kept with the Work (founder ruling "Yes, keep it all"); Sanctuary hands over nothing.
 * Real HomeView and StudioInspirationOpening in jsdom; MAIA's replies are stand-ins. Fictional writer and text.
 * @jest-environment jsdom
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

jest.mock('@/app/writers-studio/full-redesign/Shell', () => ({
  Shell: ({ work }: { work: React.ReactNode }) => React.createElement('main', { 'data-test-shell': '' }, work),
}));
jest.mock('@/app/writers-studio/useWorkVisual', () => ({ useWorkVisual: () => ({ src: null }) }));
jest.mock('@/app/dev/writers-studio-pc3-live/P4R1WorkMaterialsSummary', () => ({ __esModule: true, default: () => null }));
jest.mock('@/app/dev/writers-studio-pc3-live/P4R1ProducePanel', () => ({ __esModule: true, default: () => null }));

type Sent = { answer: string; sanctuary?: boolean; history: { speaker: string; body: string }[]; opening?: { id: string; seq: number; previous: string | null } };
const sent: Sent[] = [];
let accountMode: string | null = 'continuity';
let receipts = true;
let whileAnswering: (() => void) | null = null;
jest.mock('@/lib/http/apiBase', () => ({
  apiFetch: jest.fn(async (url: string, init?: { body?: string }) => {
    if (url === '/api/members/settings') return { ok: accountMode !== null, json: async () => ({ maia: { defaultMemoryMode: accountMode } }) };
    const body = JSON.parse(init?.body ?? '{}') as Sent;
    sent.push(body);
    whileAnswering?.();
    // As the server does: a receipt only for a declared Ordinary exchange that gives its place.
    const receipt = receipts && body.opening && body.sanctuary === false ? { receipt: `receipt-${body.opening.seq}` } : {};
    return { ok: true, status: 200, json: async () => ({ reply: `Stand-in MAIA ${sent.length}: what is it about that?`, ...receipt }) };
  }),
}));

import P4R1HomeView from '@/app/dev/writers-studio-pc3-live/P4R1HomeView';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const work = {
  id: 'fictional-work-1', title: 'The Lantern Keeper', purpose: null, form: 'Book', stage: 'writing',
  manuscriptState: 'partial-manuscript', createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z',
  expressions: [{ expressionType: 'manuscript', expressionId: 'fictional-manuscript-1', declaredAt: '2026-10-01T00:00:00Z' }],
  materials: [],
};
const manuscript = {
  id: 'fictional-manuscript-1', title: 'The Lantern Keeper', createdAt: '2026-10-01T00:00:00Z', sectionCount: 1,
  charCount: 30, keepCount: 0, draftCharCount: 30, hasDraftWriting: true, hasWriting: true,
  hasCurrentMemberContribution: true, lastMemberDraftActivityAt: '2026-10-02T00:00:00Z',
};
const orient = { kind: 'orient', resume: null, alsoWritten: [], shelf: [], feature: null, imported: [] };
const cb = {
  onMode: jest.fn(), onChooseManuscript: jest.fn(), onBegin: jest.fn(), onOpen: jest.fn(), onMakeWork: jest.fn(),
  onAddToWork: jest.fn(), onStartWriting: jest.fn(), onImport: jest.fn(), onSources: jest.fn(),
  onDoorBegin: jest.fn(), onDoorLookWithSpark: jest.fn(), onBeginWithSpark: jest.fn(), onBeginFromConversation: jest.fn(),
};
const baseProps = {
  appearance: 'night', arrival: orient, works: [work], manuscripts: [manuscript], resumeActivity: null,
  returnWork: null, returnActivity: null, markedLines: [], historyActs: [], busy: false, error: null,
  pendingMode: null, ...cb,
};

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  jest.clearAllMocks();
  sent.length = 0;
  accountMode = 'continuity'; receipts = true; whileAnswering = null;
  localStorage.clear();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

async function render(props: Record<string, unknown> = {}) {
  await act(async () => { root.render(React.createElement(P4R1HomeView, { ...baseProps, ...props } as never)); });
}
const button = (label: string) => {
  const found = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === label
    || b.querySelector('b')?.textContent?.trim() === label);
  if (!found) throw new Error('no button: ' + label + ' in ' + host.textContent);
  return found;
};
const click = async (label: string) => { await act(async () => { button(label).click(); }); };
async function type(selector: string, text: string) {
  const el = host.querySelector<HTMLTextAreaElement>(selector)!;
  expect(el).not.toBeNull();
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(el, text); el.dispatchEvent(new Event('input', { bubbles: true })); });
}
const nothingOpenedWrite = () => {
  expect(cb.onBegin).not.toHaveBeenCalled();
  expect(cb.onBeginWithSpark).not.toHaveBeenCalled();
  expect(cb.onDoorBegin).not.toHaveBeenCalled();
  expect(cb.onBeginFromConversation).not.toHaveBeenCalled();
};
const setSanctuary = (sanctuary: boolean) => {
  localStorage.setItem('maia_settings', JSON.stringify({ sanctuary }));
  window.dispatchEvent(new CustomEvent('maia-settings-changed'));
};
const note = () => host.querySelector('[data-opening-kept]')!.textContent;
async function say(text: string) {
  const first = host.querySelector('#wsio-answer') !== null;
  await type(first ? '#wsio-answer' : '#wsio-talk', text);
  await click(first ? 'Tell MAIA' : 'Send');
}
type Handed = { openingId: string; exchanges: { words: string; reply: string; receipt: string }[] } | null;
const handed = () => cb.onBeginFromConversation.mock.calls[0]![0] as Handed;

it('New Work opens the conversation with MAIA, not the one-line form', async () => {
  await render();
  await click('New Work');
  expect(host.querySelector('[data-new-work-conversation] [data-inspiration-opening]')).not.toBeNull();
  // Negative: the Q3 one-line form that went straight to Write is not what New Work shows.
  expect(host.querySelector('#p4r1-work-spark')).toBeNull();
  expect(host.querySelector('#p4r1-work-title')).toBeNull();
  nothingOpenedWrite();
});

it('many turns, no limit, no automatic Write; "I’m ready to begin" goes straight to the page with the whole conversation', async () => {
  await render();
  await click('New Work');
  await say('A lighthouse keeper who stops lighting the lamp.');
  expect(host.querySelector('[data-inspiration-opening]')?.getAttribute('data-step')).toBe('talk');
  expect(host.textContent).toContain('Stand-in MAIA 1');
  expect(note()).toBe('This conversation will stay with your Work. You can delete it any time.');
  expect(host.textContent).not.toContain('Where would you like to begin?');
  // Past the route's 20-turn history cap, which used to refuse the 11th.
  for (let i = 0; i < 12; i += 1) { await say(`Fictional thought ${i}`); nothingOpenedWrite(); }
  const last = sent[sent.length - 1]!;
  expect(last.history.length).toBeLessThanOrEqual(20);
  expect(last.history[0]!.body).toBe('A lighthouse keeper who stops lighting the lamp.');
  expect(last.opening).toMatchObject({ seq: 12, previous: 'receipt-11' });

  await click('I’m ready to begin');
  // One press: no form in between, and every word of both sides, in order.
  expect(cb.onBeginFromConversation).toHaveBeenCalledTimes(1);
  expect(host.querySelector('#wsio-bring')).toBeNull();
  expect(handed()!.exchanges).toHaveLength(13);
  expect(handed()!.exchanges[0]).toEqual({
    words: 'A lighthouse keeper who stops lighting the lamp.', reply: 'Stand-in MAIA 1: what is it about that?', receipt: 'receipt-0' });
  expect(handed()!.openingId).toBe(sent[0]!.opening!.id);
});

it('if it could not be kept, the conversation is still there: try again, or begin without keeping it', async () => {
  await render();
  await click('New Work');
  await say('A lighthouse keeper.');
  await render({ openingKeepFailed: true, error: 'Your conversation couldn’t be kept just now.' });
  expect(host.textContent).toContain('Stand-in MAIA 1');
  expect(host.textContent).toContain('couldn’t be kept just now');
  await click('Begin without keeping it');
  expect(cb.onBeginFromConversation).toHaveBeenLastCalledWith(null);
  await click('I’m ready to begin');
  expect((cb.onBeginFromConversation.mock.calls[1]![0] as Handed)!.exchanges).toHaveLength(1);
});

it('if the server gives no receipt, the page never says it will be kept', async () => {
  receipts = false;
  await render();
  await click('New Work');
  await say('A lighthouse keeper.');
  expect(note()).toContain('can’t be kept just now');
  await click('I’m ready to begin');
  expect(handed()).toBeNull();
});

it('skip: "Just let me write" still goes straight to writing', async () => {
  await render();
  await click('New Work');
  await click('Just let me write');
  expect(cb.onBegin).toHaveBeenCalledWith('');
  expect(cb.onBeginFromConversation).not.toHaveBeenCalled();
});

it('Back to Home leaves with nothing created', async () => {
  await render();
  await click('New Work');
  await click('Back to Home');
  expect(host.querySelector('[data-inspiration-opening]')).toBeNull();
  expect(button('New Work')).toBeTruthy();
  nothingOpenedWrite();
});

it('Sanctuary: nothing is kept, and the page says so', async () => {
  setSanctuary(true);
  await render();
  await click('New Work');
  await say('A fictional secret.');
  expect(sent[0]!.opening).toBeUndefined();
  expect(note()).toBe('This conversation isn’t kept.');
  await click('I’m ready to begin');
  expect(handed()).toBeNull();
});

it('switching part-way: only the Ordinary exchanges are kept, and MAIA is never handed the Sanctuary ones in Ordinary', async () => {
  setSanctuary(false);
  await render();
  await click('New Work');
  await say('Ordinary one.');
  await act(async () => setSanctuary(true));
  await say('A fictional secret.');
  await act(async () => setSanctuary(false));
  await say('Ordinary two.');
  expect(JSON.stringify(sent[2])).not.toContain('secret');
  expect(note()).toBe('What you said in Ordinary will stay with your Work. The rest won’t. You can delete it any time.');
  await click('I’m ready to begin');
  expect(handed()!.exchanges.map((x) => x.words)).toEqual(['Ordinary one.', 'Ordinary two.']);
  expect(JSON.stringify(handed())).not.toContain('secret');
});

it('turning Sanctuary on while MAIA is answering: that exchange is not kept', async () => {
  setSanctuary(false);
  await render();
  await click('New Work');
  await say('Ordinary one.');
  whileAnswering = () => setSanctuary(true);
  await say('Said as it changed.');
  whileAnswering = null;
  await act(async () => setSanctuary(false));
  await click('I’m ready to begin');
  expect(handed()!.exchanges.map((x) => x.words)).toEqual(['Ordinary one.']);
});

it('beginning with Sanctuary on keeps nothing, even what was said in Ordinary', async () => {
  setSanctuary(false);
  await render();
  await click('New Work');
  await say('Ordinary one.');
  await act(async () => setSanctuary(true));
  expect(note()).toBe('This conversation isn’t kept.');
  await click('I’m ready to begin');
  expect(handed()).toBeNull();
});

it.each([['sanctuary', true], ['continuity', false], [null, undefined]] as const)(
  'a new device follows the ACCOUNT default (%s), and an account that cannot be read keeps nothing', async (mode, sanctuary) => {
    accountMode = mode;
    await render();
    await click('New Work');
    await say('A fictional thought.');
    expect(sent[0]!.sanctuary).toBe(sanctuary);
    await click('I’m ready to begin');
    if (mode === 'continuity') expect(handed()!.exchanges).toHaveLength(1); else expect(handed()).toBeNull();
  });
