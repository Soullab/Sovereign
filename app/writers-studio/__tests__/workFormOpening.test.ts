/**
 * What the writer says they are making (founder 2026-12-16, "lets do it"): an optional field at "Where would you like to
 * begin?", in the writer's own words, never a category of ours. It reaches the Work's `form` only in a readable Ordinary
 * session; Sanctuary, blank and over-long keep nothing. Real HomeView and StudioInspirationOpening in jsdom; MAIA's replies
 * are stand-ins. Fictional writer and text.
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
type Conversation = { openingId: string; exchanges: { words: string; reply: string; receipt: string }[] } | null;
type Begun = { destination: string; conversation: Conversation; spark: string | null };
const begun = (n = 0) => cb.onBeginFromConversation.mock.calls[n]![0] as Begun;
const handed = (n = 0) => begun(n).conversation;
/* "I'm ready to begin" opens "Where would you like to begin?" (kept: founder, "this is really good"); nothing begins until a choice. */
async function begin(choice = 'Write the first page') {
  await click('I’m ready to begin');
  expect(host.textContent).toContain('Where would you like to begin?');
  expect(host.querySelector('#wsio-bring')).toBeNull(); // the "Keep these words" form is gone
  expect(cb.onBeginFromConversation).not.toHaveBeenCalled();
  await click(choice);
}


async function typeInput(selector: string, text: string) {
  const el = host.querySelector<HTMLInputElement>(selector)!;
  expect(el).not.toBeNull();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(el, text); el.dispatchEvent(new Event('input', { bubbles: true })); });
}
const formChoice = (n = 0) => (cb.onBeginFromConversation.mock.calls[n]![0] as { form?: string | null }).form;
async function toBegin() {
  await render();
  await click('New Work');
  await say('A lighthouse keeper who stops lighting the lamp.');
  await click('I’m ready to begin');
  expect(host.querySelector('[data-work-form]')).not.toBeNull();
  expect(host.textContent).toContain('What are you making?');
}

it('New Work: the writer’s own words for what they are making travel with the Work, exactly (trimmed)', async () => {
  await toBegin();
  await typeInput('#wsio-work-form', '  a book of elegies for my grandmother  ');
  expect(host.textContent).toContain('Kept with your Work in your words.');
  await click('Write the first page');
  expect(formChoice()).toBe('a book of elegies for my grandmother');
});

it('optional: left empty, nothing is sent for the form and beginning is unchanged', async () => {
  await toBegin();
  await click('Write the first page');
  expect(cb.onBeginFromConversation).toHaveBeenCalledTimes(1);
  expect(formChoice()).toBeNull();
});

it('Sanctuary: the words stay here; nothing reaches the Work', async () => {
  await toBegin();
  setSanctuary(true);
  await typeInput('#wsio-work-form', 'a scientific paper on tidal glaciers');
  expect(host.textContent).toContain('You’re in Sanctuary, so this stays here with you.');
  await click('Write the first page');
  expect(formChoice()).toBeNull();
});

it('over the limit: told plainly, and nothing is kept', async () => {
  await toBegin();
  await typeInput('#wsio-work-form', 'x'.repeat(101));
  expect(host.textContent).toContain('A few words is plenty here.');
  await click('Write the first page');
  expect(formChoice()).toBeNull();
});

it('Bring what I’ve written carries the form too', async () => {
  await toBegin();
  await typeInput('#wsio-work-form', 'a novel in letters');
  await click('Bring what I’ve written');
  expect((cb.onBeginFromConversation.mock.calls[0]![0] as { destination: string }).destination).toBe('import');
  expect(formChoice()).toBe('a novel in letters');
});
