/** @jest-environment jsdom */
/**
 * READING-DESK-01 — "Add to my reading" and the My reading panel.
 * The MAIA answer is added to the draft only, marked "from MAIA", never editable;
 * the draft shows as unsaved until the astrologer presses Save.
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const apiFetch = jest.fn();
jest.mock('@/lib/http/apiBase', () => ({ apiFetch: (...args: unknown[]) => apiFetch(...args) }));
jest.mock('../ProVoiceControls', () => ({
  ProVoiceBar: () => null,
  useReadAloud: () => ({ speak: () => {}, stop: () => {}, speaking: false, supported: false }),
}));
jest.mock('../pro-ask-maia.module.css', () => ({}), { virtual: true });
jest.mock('../pro-my-reading.module.css', () => ({}), { virtual: true });

// eslint-disable-next-line import/first
import { ProAskMaiaConversation, type ProAskRequest } from '../ProAskMaiaPanel';
// eslint-disable-next-line import/first
import ProMyReadingPanel, { OWN_READING_LINE, READING_LINE } from '../ProMyReadingPanel';
// eslint-disable-next-line import/first
import { ReadingDraftProvider } from '../readingDraft';
// eslint-disable-next-line import/first
import { PanelMemoryProvider } from '../panelMemory';
// eslint-disable-next-line import/first
import { MaiaDockProvider } from '../maiaDock';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
let nextAnswer: { answer: string; safety?: boolean };
const puts: Array<Record<string, any>> = [];
const deletes: string[] = [];
let unreadable = false;
const json = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); }); };
const button = (label: string) => Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === label) as HTMLButtonElement | undefined;

const dirtyRef = { current: false };
function render(request: ProAskRequest = { section: 'natal', subject: 'own' }, subject = 'own') {
  act(() => root.render(
    <MaiaDockProvider>
      <PanelMemoryProvider scope="m|chart">
        <ReadingDraftProvider scope="m|own-rev" subject={subject} dirtyRef={dirtyRef}>
          <ProAskMaiaConversation request={request} readsWhose="your chart" stage />
          <ProMyReadingPanel chartLabel="my chart" facts={null} />
        </ReadingDraftProvider>
      </PanelMemoryProvider>
    </MaiaDockProvider>));
}

async function ask(text = 'What stands out?') {
  const area = container.querySelector('textarea[aria-label="Your question for MAIA"]') as HTMLTextAreaElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  act(() => { setter.call(area, text); area.dispatchEvent(new Event('input', { bubbles: true })); });
  await act(async () => { button('Ask MAIA')!.click(); });
  await flush();
}

beforeEach(() => {
  puts.length = 0; deletes.length = 0; dirtyRef.current = false; unreadable = false;
  nextAnswer = { answer: 'The Moon asks for patience.' };
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
    if (url.startsWith('/api/astrology/pro/conversation')) return json(404, {});
    if (url === '/api/astrology/pro/ask') return json(200, { ...nextAnswer, threadId: 't-1', turnIndex: 1 });
    if (url.startsWith('/api/astrology/pro/readings') && init?.method === 'PUT') {
      puts.push(JSON.parse(init.body ?? '{}'));
      return json(200, { version: 1, updatedAt: '2026-12-06T00:00:00.000Z' });
    }
    if (url.startsWith('/api/astrology/pro/readings') && init?.method === 'DELETE') { deletes.push(url); return json(200, { deleted: true }); }
    if (url.startsWith('/api/astrology/pro/readings') && unreadable) return json(503, { error: 'reading_unreadable' });
    if (url.startsWith('/api/astrology/pro/readings')) return json(200, { reading: null });
    return json(404, {});
  });
  (Element.prototype as any).scrollIntoView = () => {};
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

describe('Add to my reading', () => {
  it('appends a marked MAIA block with no editable field, and shows unsaved until Save', async () => {
    render(); await flush();
    expect(container.textContent).toContain(OWN_READING_LINE);
    expect(container.textContent).not.toContain('Deleted with this chart');
    await ask();
    expect(button('Add to my reading')).toBeDefined();
    await act(async () => { button('Add to my reading')!.click(); });
    await flush();

    const quote = container.querySelector('blockquote')!;
    expect(quote.textContent).toContain('from MAIA');
    expect(quote.textContent).toContain('The Moon asks for patience.');
    expect(quote.querySelector('textarea, input, [contenteditable]')).toBeNull();
    expect(container.querySelector('ol textarea')).toBeNull();
    expect(container.textContent).toContain('Unsaved changes');
    expect(puts).toHaveLength(0);

    await act(async () => { button('Save')!.click(); });
    await flush();
    expect(puts).toHaveLength(1);
    expect(puts[0]).toMatchObject({ chart: 'mine', expectedVersion: null });
    expect(puts[0].doc.blocks[0]).toMatchObject({ kind: 'maia', text: 'The Moon asks for patience.' });
    expect(container.textContent).not.toContain('Unsaved changes');
    expect(container.textContent).toContain('Saved');
  });

  it('a section the astrologer adds is editable, and editing it marks the draft unsaved', async () => {
    render(); await flush();
    await act(async () => { button('Add a section')!.click(); });
    const area = container.querySelector('ol textarea') as HTMLTextAreaElement;
    expect(area).not.toBeNull();
    expect(container.textContent).toContain('Unsaved changes');
  });

  it('is not offered for a safety reply', async () => {
    nextAnswer = { answer: 'Please reach out to someone you trust.', safety: true };
    render(); await flush();
    await ask('I am struggling');
    expect(container.textContent).toContain('Please reach out');
    expect(button('Add to my reading')).toBeUndefined();
  });

  it('is not offered for a two-chart subject', async () => {
    render({ section: 'biwheel', subject: 'own', other: 'some-chart' }); await flush();
    await ask();
    expect(container.textContent).toContain('The Moon asks for patience.');
    expect(button('Add to my reading')).toBeUndefined();
  });

  it('tells the astrologer when the reading changed elsewhere, and does not merge', async () => {
    render(); await flush();
    await act(async () => { button('Add a section')!.click(); });
    apiFetch.mockImplementationOnce(async () => json(409, { error: 'version_conflict', version: 5 }));
    await act(async () => { button('Save')!.click(); });
    await flush();
    expect(container.textContent).toContain('changed somewhere else');
    expect(button('Reload the saved reading')).toBeDefined();
    expect(container.textContent).toContain('Unsaved changes');
  });
});

describe('Delete this reading', () => {
  async function saveOne() {
    render(); await flush();
    await act(async () => { button('Add a section')!.click(); });
    await act(async () => { button('Save')!.click(); });
    await flush();
  }

  it('is offered only once a reading has been saved', async () => {
    render(); await flush();
    expect(container.textContent).toContain('when you delete it here');
    expect(button('Delete this reading')).toBeUndefined();
    await act(async () => { button('Add a section')!.click(); });
    expect(button('Delete this reading')).toBeUndefined();
    await act(async () => { button('Save')!.click(); });
    await flush();
    expect(button('Delete this reading')).toBeDefined();
  });

  it('asks first; on confirm it calls DELETE and clears the draft, not dirty', async () => {
    await saveOne();
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => { button('Delete this reading')!.click(); });
    await flush();
    expect(confirm).toHaveBeenCalledWith('Delete your reading of this chart? This cannot be undone.');
    expect(deletes).toEqual(['/api/astrology/pro/readings?chart=mine']);
    expect(container.querySelector('ol textarea')).toBeNull();
    expect(container.textContent).not.toContain('Unsaved changes');
    expect(button('Delete this reading')).toBeUndefined();
    confirm.mockRestore();
  });

  it('does nothing when cancelled', async () => {
    await saveOne();
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
    await act(async () => { button('Delete this reading')!.click(); });
    await flush();
    expect(deletes).toHaveLength(0);
    expect(container.querySelector('ol textarea')).not.toBeNull();
    confirm.mockRestore();
  });

  it('keeps the draft and says so calmly when deleting fails', async () => {
    await saveOne();
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
    apiFetch.mockImplementationOnce(async () => json(503, { error: 'reading_not_deleted' }));
    await act(async () => { button('Delete this reading')!.click(); });
    await flush();
    expect(container.textContent).toContain('could not be deleted just now');
    expect(container.querySelector('ol textarea')).not.toBeNull();
    confirm.mockRestore();
  });
});

describe('disclosure for a saved chart', () => {
  it('says the reading is deleted with the chart', async () => {
    render({ section: 'natal', subject: 'chart-7' }, 'chart-7'); await flush();
    expect(container.textContent).toContain(READING_LINE);
  });
});

describe('an unreadable reading', () => {
  it('is explained, cannot be edited, and can be deleted after confirming', async () => {
    unreadable = true;
    render(); await flush();
    expect(container.textContent).toContain('cannot be opened just now');
    expect(button('Add a section')).toBeUndefined();
    expect(button('Save')).toBeUndefined();
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
    await act(async () => { button('Delete this unreadable reading')!.click(); });
    await flush();
    expect(deletes).toHaveLength(0);
    confirm.mockReturnValue(true);
    await act(async () => { button('Delete this unreadable reading')!.click(); });
    await flush();
    expect(confirm).toHaveBeenCalledWith('Delete your reading of this chart? This cannot be undone.');
    expect(deletes).toEqual(['/api/astrology/pro/readings?chart=mine']);
    // Gone: the astrologer can start again.
    expect(button('Add a section')).toBeDefined();
    confirm.mockRestore();
  });
});

describe('save and delete do not overlap', () => {
  it('disables Delete while a save is in flight, and Save while a delete is', async () => {
    render(); await flush();
    await act(async () => { button('Add a section')!.click(); });
    await act(async () => { button('Save')!.click(); });
    await flush();
    await act(async () => { button('Add a section')!.click(); });
    let release!: () => void;
    apiFetch.mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(json(200, { version: 2, updatedAt: 'x' })); }));
    await act(async () => { button('Save')!.click(); });
    expect(button('Delete this reading')!.disabled).toBe(true);
    await act(async () => { release(); });
    await flush();
    expect(button('Delete this reading')!.disabled).toBe(false);

    await act(async () => { button('Add a section')!.click(); });
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
    apiFetch.mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(json(200, { deleted: true })); }));
    await act(async () => { button('Delete this reading')!.click(); });
    expect(button('Save')!.disabled).toBe(true);
    await act(async () => { release(); });
    await flush();
    confirm.mockRestore();
  });
});

describe('leaving with unsaved changes', () => {
  it('tells the cockpit whether the draft is unsaved, so it can ask before dropping it', async () => {
    render(); await flush();
    expect(dirtyRef.current).toBe(false);
    await act(async () => { button('Add a section')!.click(); });
    expect(dirtyRef.current).toBe(true);
    await act(async () => { button('Save')!.click(); });
    await flush();
    expect(dirtyRef.current).toBe(false);
  });
});
