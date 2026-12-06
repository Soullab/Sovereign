/** @jest-environment jsdom */
/**
 * M8 Clearing (#1893, #2578).
 * 1. The always-visible disclosure stays true for every option the member turns on:
 *    it names other systems and kept memory exactly when they are sent.
 * 2. On a phone (wheel pinned) a new answer is brought into view below the wheel,
 *    but resuming a kept conversation does not move the page.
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

// eslint-disable-next-line import/first
import { ProAskMaiaConversation, readsLine } from '../ProAskMaiaPanel';
// eslint-disable-next-line import/first
import { PanelMemoryProvider } from '../panelMemory';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
let pinned: HTMLDivElement;
const scrolls: Array<{ el: Element; opts: unknown }> = [];
let resumeTurns: Array<{ q: string; a: string; turnIndex: number }> = [];
const asked: Array<Record<string, unknown>> = [];

const json = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });

function render() {
  act(() => root.render(React.createElement(PanelMemoryProvider, { scope: 'member|chart-1' },
    React.createElement(ProAskMaiaConversation, { request: { section: 'natal', subject: 'own' }, readsWhose: 'your chart', stage: true }))));
}
const flush = async () => { for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve(); }); };
const disclosure = () => container.textContent ?? '';
const box = (label: string) => Array.from(container.querySelectorAll('label'))
  .find((l) => l.textContent?.includes(label))?.querySelector('input') as HTMLInputElement;
const startScrolls = () => scrolls.filter((s) => (s.opts as { block?: string })?.block === 'start');

async function askOnce(text = 'What stands out?') {
  const area = container.querySelector('textarea') as HTMLTextAreaElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  act(() => { setter.call(area, text); area.dispatchEvent(new Event('input', { bubbles: true })); });
  const button = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Ask MAIA') as HTMLButtonElement;
  await act(async () => { button.click(); });
  await flush();
}

beforeEach(() => {
  scrolls.length = 0; asked.length = 0; resumeTurns = [];
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
    if (url.startsWith('/api/astrology/pro/conversation')) {
      return resumeTurns.length ? json(200, { threadId: 't-kept', turns: resumeTurns }) : json(404, {});
    }
    if (url === '/api/astrology/pro/ask') {
      asked.push(JSON.parse(init?.body ?? '{}'));
      return json(200, { answer: 'A calculated answer.', threadId: 't-1', turnIndex: asked.length });
    }
    return json(404, {});
  });
  (Element.prototype as any).scrollIntoView = function (opts: unknown) { scrolls.push({ el: this, opts }); };
  pinned = document.createElement('div');
  pinned.id = 'the-chart';
  pinned.style.position = 'sticky';
  document.body.append(pinned);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); pinned.remove(); });

describe('the visible disclosure tells the truth for every option', () => {
  it('says only this section when nothing else is sent', () => {
    const line = readsLine({ readsWhose: 'your chart', allSystems: false, withMe: false });
    expect(line).toContain('only this section’s calculated facts');
    expect(line).toContain('not names or birth details');
    expect(line).not.toMatch(/keep with her/);
  });

  it('names the other systems, and drops "only", when they are drawn in', () => {
    const line = readsLine({ readsWhose: 'your chart', allSystems: true, withMe: false });
    expect(line).not.toContain('only this section');
    expect(line).toMatch(/progressions, Four Pillars, Maya count/);
  });

  it('names kept memory when the member turns on the personal reading', () => {
    expect(readsLine({ readsWhose: 'your chart', allSystems: false, withMe: true })).toMatch(/also reads what you keep with her/);
  });

  it('changes on screen exactly when the request changes', async () => {
    render(); await flush();
    expect(disclosure()).toContain('only this section’s calculated facts');

    act(() => { box('Draw on all systems').click(); });
    expect(disclosure()).toMatch(/those of the other systems/);
    act(() => { box('Read this with what you know about me').click(); });
    expect(disclosure()).toMatch(/also reads what you keep with her/);

    await askOnce();
    expect(asked[0].include).toEqual(['four-pillars', 'progressions', 'maya']);
    expect(asked[0].personal).toBe(true);
  });

  it('sends neither when the line does not name them', async () => {
    render(); await flush();
    await askOnce();
    expect(asked[0].include).toBeUndefined();
    expect(asked[0].personal).toBeUndefined();
  });
});

describe('phone: the new answer is brought below the pinned wheel', () => {
  it('scrolls a new answer into view when the wheel is pinned', async () => {
    render(); await flush();
    await askOnce();
    expect(startScrolls()).toHaveLength(1);
  });

  it('does not move the page when a kept conversation resumes', async () => {
    resumeTurns = [{ q: 'Earlier question', a: 'Earlier answer', turnIndex: 0 }];
    render(); await flush();
    expect(container.textContent).toContain('Earlier answer');
    expect(startScrolls()).toHaveLength(0);
    await askOnce();
    expect(startScrolls()).toHaveLength(1);
  });

  it('leaves wider layouts alone when the wheel is not pinned', async () => {
    pinned.style.position = 'static';
    render(); await flush();
    await askOnce();
    expect(startScrolls()).toHaveLength(0);
  });
});
