/** @jest-environment jsdom */
/**
 * Earlier versions (founder direction 2026-12-15): a writer can read any version and restore it without losing the page they have now.
 * Restore ALWAYS keeps the page as a version first; if that cannot happen, nothing is restored (the meaningful negative).
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const checkpoint = jest.fn();
const restore = jest.fn();
const list = jest.fn();
jest.mock('@/app/press/manuscript/workingDraftClient', () => ({
  checkpointServerDraft: (...a: unknown[]) => checkpoint(...a),
  restoreRevision: (...a: unknown[]) => restore(...a),
  loadRevisions: (...a: unknown[]) => list(...a),
  newIdempotencyKey: () => 'k',
}));
jest.mock('@/lib/http/apiBase', () => ({
  apiFetch: jest.fn(async (path: string) => ({
    ok: true,
    json: async () => (path.includes('/revisions/') ? { content: 'An earlier page.\n\nIts second paragraph.' } : { version: 8 }),
  })),
}));
import { EarlierVersions } from '@/app/dev/writers-studio-pc3-live/EarlierVersions';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement; let root: Root;
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); }); };
const click = async (sel: string) => { await act(async () => { host.querySelector<HTMLButtonElement>(sel)!.click(); }); await flush(); };

async function mount(onRestored = jest.fn(), settle = jest.fn(async () => true)) {
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  await act(async () => { root.render(<EarlierVersions manuscriptId="m1" settle={settle} currentRevision={() => 7} onRestored={onRestored} />); });
  await flush();
  return { onRestored, settle };
}

beforeEach(() => {
  checkpoint.mockReset(); restore.mockReset(); list.mockReset();
  list.mockResolvedValue({ kind: 'ok', revisions: [
    { revisionNumber: 1, note: null, contentChars: 580, createdAt: '2026-12-14T10:00:00Z', restorable: true },
    { revisionNumber: 2, note: null, contentChars: 640, createdAt: '2026-12-15T10:00:00Z', restorable: true },
  ] });
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

it('lists versions newest first and reads one without changing anything', async () => {
  await mount();
  const items = [...host.querySelectorAll('[data-earlier-version]')].map((b) => b.getAttribute('data-earlier-version'));
  expect(items).toEqual(['2', '1']);
  await click('[data-earlier-version="1"]');
  expect(host.querySelector('[data-earlier-version-preview="1"]')!.textContent).toContain('Its second paragraph.');
  expect(checkpoint).not.toHaveBeenCalled();
  expect(restore).not.toHaveBeenCalled();
});

it('restore keeps the page as a version first, then restores on the new version', async () => {
  checkpoint.mockResolvedValue({ kind: 'ok', revisionCount: 3, revisionId: 8, updatedAt: 'x' });
  restore.mockResolvedValue({ kind: 'ok', revisionId: 9 });
  const { onRestored, settle } = await mount();
  await click('[data-earlier-version="1"]');
  await click('[data-earlier-version-restore]');
  await click('[data-earlier-version-restore-confirm]');
  expect(settle).toHaveBeenCalled();
  expect(checkpoint).toHaveBeenCalledWith(expect.anything(), 'm1', { baseRevisionId: 7, idempotencyKey: 'k' });
  expect(checkpoint.mock.invocationCallOrder[0]).toBeLessThan(restore.mock.invocationCallOrder[0]!);
  expect(restore).toHaveBeenCalledWith(expect.anything(), 'm1', 1, { baseRevisionId: 8, idempotencyKey: 'k' });
  expect(onRestored).toHaveBeenCalled();
});

it('if the page cannot be kept first, nothing is restored and the writer is told', async () => {
  checkpoint.mockResolvedValue({ kind: 'error' });
  const { onRestored } = await mount();
  await click('[data-earlier-version="1"]');
  await click('[data-earlier-version-restore]');
  await click('[data-earlier-version-restore-confirm]');
  expect(restore).not.toHaveBeenCalled();
  expect(onRestored).not.toHaveBeenCalled();
  expect(host.textContent).toContain('Nothing has changed');
});

it('if the latest words are still saving, nothing is kept or restored', async () => {
  await mount(jest.fn(), jest.fn(async () => false));
  await click('[data-earlier-version="1"]');
  await click('[data-earlier-version-restore]');
  await click('[data-earlier-version-restore-confirm]');
  expect(checkpoint).not.toHaveBeenCalled();
  expect(restore).not.toHaveBeenCalled();
});
