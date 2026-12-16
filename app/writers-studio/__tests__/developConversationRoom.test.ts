/**
 * Founder screenshot 2026-12-03: in Develop, MAIA's answer was held in a strip 66px tall because the notices above it kept their
 * full size. Once a conversation has turns, each notice takes one line; nothing that is consent goes out of sight.
 * Real components; the reading-permission client is faked (no network). Not a browser run: it proves what is rendered, not the
 * heights a writer sees.
 * @jest-environment jsdom
 */
import React, { act } from 'react';
import fs from 'fs';
import path from 'path';
import { createRoot, type Root } from 'react-dom/client';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const getReadScope = jest.fn();
const setReadScope = jest.fn();
jest.mock('@/lib/writersStudio/readScopeClient', () => ({
  getReadScope: (...a: unknown[]) => getReadScope(...a),
  setReadScope: (...a: unknown[]) => setReadScope(...a),
}));
const posture = jest.fn();
jest.mock('@/lib/sanctuary/currentClientPosture', () => ({ readCurrentSanctuaryPosture: () => posture() }));
jest.mock('@/lib/settings/sessionSanctuaryInit', () => ({ applySessionSanctuary: jest.fn() }));
jest.mock('@/app/writers-studio/canvas/SettledDecisions', () => ({ __esModule: true, default: () => null }));
jest.mock('@/lib/writersStudio/workKindClient', () => ({ setWorkKindClient: jest.fn() }));

import ReadScopeControl from '@/app/writers-studio/canvas/ReadScopeControl';
import { DevelopCompanion, StageReadingInvitation, DEVELOP_CONVERSATION_FLOOR, type StageReading } from '@/app/dev/writers-studio-pc3-live/DevelopStage';

let root: Root; let host: HTMLDivElement;
beforeEach(() => {
  getReadScope.mockReset(); setReadScope.mockReset(); posture.mockReset();
  posture.mockReturnValue({ resolved: true, sanctuary: false });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });
const q = (s: string) => host.querySelector<HTMLElement>(s);
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };

const LONG = 'MAIA may read your saved work when your question needs it.';

async function scope(props: Record<string, unknown>) {
  act(() => root.render(React.createElement(ReadScopeControl, { manuscriptId: 'm1', ...props } as any)));
  await flush();
}

describe('reading permission, compact', () => {
  test('before any turn it is said in full, as it was', async () => {
    getReadScope.mockResolvedValue({ level: 'work' });
    await scope({ compact: true });
    expect(q('[data-read-scope-control="brief"]')).toBeNull();
    expect(host.textContent).toContain(LONG);
  });

  test('once a conversation has turns it is one line, and Stop is still on it and still stops', async () => {
    getReadScope.mockResolvedValue({ level: 'work' });
    setReadScope.mockResolvedValue(null);
    await scope({ compact: true, brief: true });
    const line = q('[data-read-scope-control="brief"]')!;
    expect(line.textContent).toContain('MAIA reads your whole book');
    expect(line.textContent).not.toContain(LONG);
    const stop = q('[data-read-scope-stop]') as HTMLButtonElement;
    expect(stop.textContent).toBe('Stop sharing');
    await act(async () => { stop.click(); await Promise.resolve(); });
    expect(setReadScope).toHaveBeenCalledWith('m1', { action: 'revoke' });
    await flush();
    expect(host.textContent).toContain('Stopped. MAIA now reads only the passage you are in.');
  });

  test('the Ordinary / Sanctuary question is NOT shortened: asked in full, with its note, until the writer answers', async () => {
    getReadScope.mockResolvedValue({ level: 'work' });
    posture.mockReturnValue({ resolved: false });
    await scope({ compact: true, brief: true });
    expect(q('[data-session-posture-choice]')!.textContent).toContain('How would you like me to hold this session? I won’t guess. Ordinary can be remembered; Sanctuary is never saved.');
    expect(q('[data-session-posture="ordinary"]')).not.toBeNull();
    expect(q('[data-session-posture="sanctuary"]')).not.toBeNull();
    expect(q('[data-read-scope-posture-note]')!.textContent).toContain('she doesn’t yet know how to hold this session');
  });

  test('Sanctuary on: the one line still says the permission is not being used', async () => {
    getReadScope.mockResolvedValue({ level: 'work' });
    posture.mockReturnValue({ resolved: true, sanctuary: true });
    await scope({ compact: true, brief: true });
    expect(q('[data-read-scope-posture-note]')!.textContent).toContain('Sanctuary is on, so MAIA is reading only the passage you are in.');
  });

  test('brief changes nothing outside compact, and offers no permission where compact never did', async () => {
    getReadScope.mockResolvedValue(null);
    await scope({ compact: true, brief: true });
    expect(host.textContent).toBe('');
    act(() => root.unmount()); root = createRoot(host);
    getReadScope.mockResolvedValue({ level: 'work' });
    await scope({ brief: true });
    expect(q('[data-read-scope-control="brief"]')).toBeNull();
    expect(host.textContent).toContain(LONG);
  });
});

describe('MAIA’s column in Develop', () => {
  const companion = (props: Record<string, unknown>) =>
    act(() => root.render(React.createElement(DevelopCompanion, { conversation: React.createElement('div', { 'data-fake-conversation': 'true' }), lastRead: null, ...props } as any)));

  test('what she read for her last answer stays on the face of the column in both states (L8)', () => {
    companion({ brief: true, lastRead: [{ sectionId: 's2', label: 'Salt' }] });
    expect(q('[data-develop-she-read]')!.textContent).toBe('Read for her last answer: Salt');
    companion({ brief: true, lastRead: [] });
    expect(q('[data-develop-she-read]')!.textContent).toBe('Read for her last answer: only the chapter you were on.');
  });

  test('at rest the column says nothing about reading; behind ••• it explains, and never claims "nothing"', () => {
    companion({});
    expect(q('[data-develop-she-read]')).toBeNull();
    companion({ more: true });
    const full = q('[data-develop-she-read]')!.textContent!;
    expect(full).toContain('only if you have let her read your saved work');
    companion({ brief: true, more: true });
    const one = q('[data-develop-she-read]')!.textContent!;
    expect(one).toBe('After her next answer, this line shows exactly what she read for it.');
    expect(one.length).toBeLessThan(full.length / 2);
  });

  test('the conversation has a floor in this column, and the floor is not put on the shared conversation component', () => {
    companion({});
    expect(q('[data-develop-conversation]')!.style.minHeight).toBe(DEVELOP_CONVERSATION_FLOOR);
    const shared = fs.readFileSync(path.join(process.cwd(), 'app/writers-studio/canvas/WorkConversation.tsx'), 'utf8');
    expect(shared).not.toContain('DEVELOP_CONVERSATION_FLOOR');
  });
});

describe('the offer to read the chapter', () => {
  const reading = (over: Partial<StageReading> = {}): StageReading =>
    ({ status: 'idle', progress: null, error: null, chapterLabel: 'Section 1', chapterWords: 420, items: [], ...over });
  const mount = (r: StageReading, over: Record<string, unknown> = {}) => {
    const onRead = jest.fn(); const onCheckpointAndRead = jest.fn();
    act(() => root.render(React.createElement(StageReadingInvitation, { reading: r, needsCheckpoint: false, onRead, onCheckpointAndRead, ...over } as any)));
    return { onRead, onCheckpointAndRead };
  };

  test('with a conversation on screen it is one line; the same button does the same act, once, and only on a click', () => {
    const h = mount(reading(), { brief: true });
    expect(host.textContent).toContain('No completed reading of Section 1 yet.');
    expect(host.textContent).not.toContain('Would you like her to read it?');
    const b = q('[data-develop-maia-read-chapter]') as HTMLButtonElement;
    expect(b.textContent).toBe('Read this chapter with MAIA');
    expect(h.onRead).not.toHaveBeenCalled();
    act(() => { b.click(); b.click(); });
    expect(h.onRead).toHaveBeenCalledTimes(1);
    expect(h.onCheckpointAndRead).not.toHaveBeenCalled();
  });

  test('never shortened: the checkpoint notice, a failure, and progress', () => {
    mount(reading(), { brief: true, needsCheckpoint: true });
    expect(host.textContent).not.toContain('No completed reading of');
    expect(host.textContent).toContain('this saves a checkpoint first');
    mount(reading({ status: 'error', error: 'MAIA could not finish this reading. Your writing is unchanged.' }), { brief: true });
    expect(host.textContent).not.toContain('No completed reading of');
    expect(host.textContent).toContain('Your writing is unchanged.');
    mount(reading({ status: 'reading' }), { brief: true });
    expect(host.textContent).not.toContain('No completed reading of');
    expect(host.textContent).toContain('MAIA is reading Section 1');
  });
});

test('the View tells the column only whether there are turns, and the conversation reports only that', () => {
  const view = fs.readFileSync(path.join(process.cwd(), 'app/dev/writers-studio-pc3-live/P4R1DevelopView.tsx'), 'utf8');
  expect(view).toContain('onHasTurns={setStageTalking}');
  expect(view).toMatch(/<DevelopCompanion\s+lastRead=\{lastRead\}\s+brief=\{stageTalking\}/);
  const shared = fs.readFileSync(path.join(process.cwd(), 'app/writers-studio/canvas/WorkConversation.tsx'), 'utf8');
  expect(shared).toContain('useEffect(() => { onHasTurns?.(hasTurns); }, [hasTurns, onHasTurns]);');
  expect(shared).toContain('compact brief={hasTurns}');
});
