/**
 * Founder acceptance 2026-12-14: New Work (a writer who already has Works) is a conversation with MAIA, not a one-line
 * form that opens Write. One question at a time, no question limit, nothing opens Write until the writer chooses to,
 * "Just let me write" still skips, and Write can bring the writer back to the conversation (held in memory only).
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

const sent: { answer: string; history: { speaker: string; body: string }[] }[] = [];
jest.mock('@/lib/http/apiBase', () => ({
  apiFetch: jest.fn(async (_url: string, init?: { body?: string }) => {
    const body = JSON.parse(init?.body ?? '{}');
    sent.push(body);
    return { ok: true, status: 200, json: async () => ({ reply: `Stand-in MAIA ${sent.length}: what is it about that?` }) };
  }),
}));

import P4R1HomeView from '@/app/dev/writers-studio-pc3-live/P4R1HomeView';
import {
  attachOpeningConversation,
  holdOpeningConversation,
  openingConversationFor,
  releaseOpeningConversation,
} from '@/lib/writersStudio/openingConversationMemory';

import { clearLivingBookmarks } from '@/lib/writersStudio/livingBookmark';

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
  onDoorBegin: jest.fn(), onDoorLookWithSpark: jest.fn(), onBeginWithSpark: jest.fn(), onReturnToWriting: jest.fn(),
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
  releaseOpeningConversation();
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
};

it('New Work opens the conversation with MAIA, not the one-line form', async () => {
  await render();
  await click('New Work');
  expect(host.querySelector('[data-new-work-conversation] [data-inspiration-opening]')).not.toBeNull();
  // Negative: the Q3 one-line form that went straight to Write is not what New Work shows.
  expect(host.querySelector('#p4r1-work-spark')).toBeNull();
  expect(host.querySelector('#p4r1-work-title')).toBeNull();
  nothingOpenedWrite();
});

it('many turns, one question at a time, no limit, no automatic Write; ready → Write → back to the conversation', async () => {
  await render();
  await click('New Work');
  await type('#wsio-answer', 'A lighthouse keeper who stops lighting the lamp.');
  await click('Tell MAIA');
  // Her first reply opens the conversation itself: no check buttons, no "where to begin" after one question.
  expect(host.querySelector('[data-inspiration-opening]')?.getAttribute('data-step')).toBe('talk');
  expect(host.textContent).toContain('Stand-in MAIA 1');
  expect(host.textContent).not.toContain('Where would you like to begin?');
  nothingOpenedWrite();
  // Twelve more turns: past the route's 20-turn history cap, which used to refuse the 11th.
  for (let i = 0; i < 12; i += 1) {
    await type('#wsio-talk', `Fictional thought ${i}`);
    await click('Send');
    nothingOpenedWrite();
  }
  expect(host.querySelector('[data-inspiration-opening]')?.getAttribute('data-step')).toBe('talk');
  expect(host.textContent).toContain('Stand-in MAIA 13');
  const last = sent[sent.length - 1];
  expect(last.history.length).toBeLessThanOrEqual(20);
  expect(last.history[0].body).toBe('A lighthouse keeper who stops lighting the lamp.');
  expect(host.querySelector('[role="alert"]')).toBeNull();

  await click('I’m ready to begin');
  nothingOpenedWrite();
  // Deliberate keeping: the box shows exactly what will be kept, and the writer adds what they discovered.
  expect(host.querySelector<HTMLTextAreaElement>('#wsio-bring')!.value).toBe('A lighthouse keeper who stops lighting the lamp.');
  await type('#wsio-bring', 'He stops because someone he loved never came home.');
  await click('Back to the conversation');
  await click('I’m ready to begin');
  expect(host.querySelector<HTMLTextAreaElement>('#wsio-bring')!.value).toBe('He stops because someone he loved never came home.');
  await click('Keep these words');
  nothingOpenedWrite();
  await click('Write the first page');
  expect(cb.onDoorBegin).toHaveBeenCalledWith('write', 'He stops because someone he loved never came home.');
  // The controller ties the held conversation to the new writing place once it exists.
  attachOpeningConversation('fictional-manuscript-new');
  const held = openingConversationFor('fictional-manuscript-new');
  expect(held).not.toBeNull();
  expect(held!.length).toBe(2 + 24);
  expect(openingConversationFor('fictional-manuscript-1')).toBeNull();

  // Back from Write: the conversation is there, open where it was left, and MAIA is still in it.
  act(() => root.unmount());
  root = createRoot(host);
  await render({ openingResume: { manuscriptId: 'fictional-manuscript-new', turns: held! } });
  expect(host.querySelector('[data-inspiration-opening]')?.getAttribute('data-step')).toBe('talk');
  expect(host.textContent).toContain('Fictional thought 11');
  await type('#wsio-talk', 'One more thing about the lamp.');
  await click('Send');
  expect(openingConversationFor('fictional-manuscript-new')!.length).toBe(2 + 26);
  await click('Back to writing');
  expect(cb.onReturnToWriting).toHaveBeenCalledWith('fictional-manuscript-new');
});

it('skip: "Just let me write" still goes straight to writing', async () => {
  await render();
  await click('New Work');
  await click('Just let me write');
  expect(cb.onBegin).toHaveBeenCalledWith('');
  expect(openingConversationFor('anything')).toBeNull();
});

it('Back to Home leaves with nothing created', async () => {
  await render();
  await click('New Work');
  await click('Back to Home');
  expect(host.querySelector('[data-inspiration-opening]')).toBeNull();
  expect(button('New Work')).toBeTruthy();
  nothingOpenedWrite();
});

it('Sanctuary: nothing is held, not even in this tab, and no spark reaches the Work', async () => {
  localStorage.setItem('maia_settings', JSON.stringify({ sanctuary: true }));
  await render();
  await click('New Work');
  await type('#wsio-answer', 'A fictional secret.');
  await click('Tell MAIA');
  expect(host.textContent).toContain('This conversation isn’t kept.');
  await click('I’m ready to begin');
  await click('Continue');
  await click('Write the first page');
  expect(cb.onDoorBegin).toHaveBeenCalledWith('write', null);
  attachOpeningConversation('fictional-manuscript-new');
  expect(openingConversationFor('fictional-manuscript-new')).toBeNull();
});

it('signing out lets the held conversation go', () => {
  holdOpeningConversation([{ speaker: 'author', body: 'Fictional words.', ordinary: true }]);
  attachOpeningConversation('fictional-manuscript-new');
  expect(openingConversationFor('fictional-manuscript-new')).not.toBeNull();
  clearLivingBookmarks();
  expect(openingConversationFor('fictional-manuscript-new')).toBeNull();
});

it.each([[true], [false]])('a writer who began with "I don’t know yet" can keep what they found (%s), and never the button’s words', async (keeps) => {
  await render();
  await click('New Work');
  await click('I don’t know yet');
  await type('#wsio-talk', 'Maybe it is about my grandmother’s boat.');
  await click('Send');
  await click('I’m ready to begin');
  expect(host.querySelector<HTMLTextAreaElement>('#wsio-bring')!.value).toBe('');
  expect(button('Keep these words').hasAttribute('disabled')).toBe(true);
  if (keeps) { await type('#wsio-bring', 'My grandmother’s boat.'); await click('Keep these words'); }
  else await click('Begin without keeping any');
  await click('Write the first page');
  expect(cb.onDoorBegin).toHaveBeenCalledWith('write', keeps ? 'My grandmother’s boat.' : null);
});

it('words said in Sanctuary stay in Sanctuary after a switch to Ordinary: not sent on, not held, not offered for keeping', async () => {
  await render();
  await click('New Work');
  await click('Sanctuary');
  await type('#wsio-answer', 'A fictional secret.');
  await click('Tell MAIA');
  await click('Ordinary');
  await type('#wsio-talk', 'A fictional lighthouse.');
  await click('Send');
  expect(JSON.stringify(sent[sent.length - 1])).not.toContain('secret');
  expect(sent[sent.length - 1].history).toEqual([]);
  await type('#wsio-talk', 'A fictional lamp.');
  await click('Send');
  expect(sent[sent.length - 1].history.map((t) => t.body)).toEqual(['A fictional lighthouse.', 'Stand-in MAIA 2: what is it about that?']);
  await click('I’m ready to begin');
  expect(host.querySelector<HTMLTextAreaElement>('#wsio-bring')!.value).toBe('');
  await click('Begin without keeping any');
  await click('Write the first page');
  attachOpeningConversation('fictional-manuscript-2');
  const held = openingConversationFor('fictional-manuscript-2')!;
  expect(held.map((t) => t.body)).toEqual(['A fictional lighthouse.', 'Stand-in MAIA 2: what is it about that?', 'A fictional lamp.', 'Stand-in MAIA 3: what is it about that?']);
});

it('a switch to Sanctuary while MAIA is answering: that exchange is not held either', async () => {
  await render();
  await click('New Work');
  await type('#wsio-answer', 'A fictional half-said thing.');
  const { apiFetch } = jest.requireMock('@/lib/http/apiBase') as { apiFetch: jest.Mock };
  let answer: (v: unknown) => void = () => {};
  apiFetch.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  await click('Tell MAIA');
  await click('Sanctuary');
  await act(async () => { answer({ ok: true, status: 200, json: async () => ({ reply: 'Stand-in late reply.' }) }); });
  await click('Ordinary');
  await click('I’m ready to begin');
  await click('Begin without keeping any');
  await click('Write the first page');
  attachOpeningConversation('fictional-manuscript-3');
  expect(openingConversationFor('fictional-manuscript-3')).toBeNull();
});
