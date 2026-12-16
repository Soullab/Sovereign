/**
 * The dawn opening (founder 2026-12-15: "build"; reference mock-up dawn.html). A returning writer meets the Work's name, the
 * line that called it, and ONE way back in; then three quiet doors; then a plain library where each Work carries its own
 * line, with Open / Publish / Delete behind •••. Component-level, jsdom, fictional data.
 *
 * @jest-environment jsdom
 */
import React, { act } from 'react';
import fs from 'fs';
import path from 'path';
import { createRoot, type Root } from 'react-dom/client';

jest.mock('@/app/writers-studio/full-redesign/Shell', () => ({
  Shell: ({ work }: { work: React.ReactNode }) => React.createElement('main', { 'data-test-shell': '' }, work),
}));
jest.mock('@/app/dev/writers-studio-pc3-live/P4R1WorkMaterialsSummary', () => ({ __esModule: true, default: () => null }));
jest.mock('@/app/dev/writers-studio-pc3-live/P4R1ProducePanel', () => ({ __esModule: true, default: () => null }));

import P4R1HomeView from '@/app/dev/writers-studio-pc3-live/P4R1HomeView';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const expression = (id: string) => ({ expressionType: 'manuscript', expressionId: id, declaredAt: '2026-10-01T00:00:00Z' });
const makeWork = (id: string, title: string, purpose: string | null, manuscriptId: string) => ({
  id, title, purpose, form: 'Novel', stage: 'writing', manuscriptState: 'partial-manuscript',
  createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z', expressions: [expression(manuscriptId)], materials: [],
});
const makeManuscript = (id: string, title: string, charCount: number) => ({
  id, title, createdAt: '2026-10-01T00:00:00Z', sectionCount: 10, charCount, keepCount: 0, draftCharCount: charCount,
  hasDraftWriting: charCount > 0, hasWriting: charCount > 0, hasCurrentMemberContribution: true, lastMemberDraftActivityAt: '2026-10-02T00:00:00Z',
});
const salt = makeWork('fictional-salt', 'The Salt Year', 'A harbour town holding its breath through one long year of waiting.', 'fictional-m-salt');
const river = makeWork('fictional-river', 'Letters to the River', 'Everything I could not say, written to the water instead.', 'fictional-m-river');
const manuscripts = [makeManuscript('fictional-m-salt', 'The Salt Year', 1254), makeManuscript('fictional-m-river', 'Letters', 600)];
const orient = { kind: 'orient', resume: null, alsoWritten: [], shelf: [], feature: null, imported: [] };

const onOpen = jest.fn();
const props = {
  appearance: 'night', arrival: orient, works: [salt, river], manuscripts,
  resumeActivity: null, returnWork: salt, returnActivity: null,
  markedLines: [], historyActs: [], busy: false, error: null, pendingMode: null,
  onMode: jest.fn(), onChooseManuscript: jest.fn(), onBegin: jest.fn(), onOpen,
  onMakeWork: jest.fn(), onAddToWork: jest.fn(), onStartWriting: jest.fn(), onImport: jest.fn(), onSources: jest.fn(),
  onDeleteWriting: jest.fn(), onDeleteWork: jest.fn(), onRemoveWork: jest.fn(),
};

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  onOpen.mockReset();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(React.createElement(P4R1HomeView, props as any)));
});
afterEach(() => { act(() => root.unmount()); host.remove(); });
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim();

describe('the dawn opening', () => {
  it('welcomes the writer back to the Work by name, with the line that called it and one way in', () => {
    const anchor = host.querySelector('.p4r1-home-dawn [data-dawn]');
    expect(anchor).not.toBeNull();
    expect(text(anchor!.querySelector('.fr-home-eyebrow'))).toBe('Welcome back');
    expect(text(anchor!.querySelector('h1[data-work-title]'))).toBe('The Salt Year');
    expect(text(anchor!.querySelector('[data-spark]'))).toBe('“A harbour town holding its breath through one long year of waiting.”');
    const go = Array.from(anchor!.querySelectorAll('.p4r1-dawn-go button'));
    expect(go.map(text)).toEqual(['Continue writing →']);
    act(() => (go[0] as HTMLButtonElement).click());
    expect(onOpen).toHaveBeenCalledWith('fictional-m-salt', undefined);
  });

  it('keeps Publish and Delete for this Work behind •••, not beside the way in', () => {
    const anchor = host.querySelector('[data-dawn]')!;
    const more = anchor.querySelector('details[data-work-more]');
    expect(more).not.toBeNull();
    expect(Array.from(more!.querySelectorAll('button')).map(text)).toEqual(expect.arrayContaining(['Publish', 'Delete']));
    expect(Array.from(anchor.querySelectorAll('header button')).map(text)).toEqual(['Continue writing →']);
  });

  it('offers the three doors in one row', () => {
    const row = host.querySelector('[aria-label="Start or bring writing"] .p4r1-entries');
    expect(Array.from(row!.querySelectorAll('button')).map(text)).toEqual(['New Work', 'Import writing', 'Notes & sources']);
  });

  it('lists the other Works plainly: name, its own line, one fact, and ••• with Open', () => {
    const rows = host.querySelectorAll('[data-home-other-works] .p4r1-work-row');
    expect(rows).toHaveLength(1);
    expect(text(rows[0].querySelector('h3'))).toBe('Letters to the River');
    expect(text(rows[0].querySelector('[data-spark]'))).toBe('“Everything I could not say, written to the water instead.”');
    expect(text(rows[0].querySelector('.p4r1-work-row-meta'))).toBe('Novel · 10 sections · ~100 words');
    expect(rows[0].querySelector('img')).toBeNull();
    expect(Array.from(rows[0].querySelectorAll('details button')).map(text)).toEqual(expect.arrayContaining(['Open', 'Publish', 'Delete']));
  });

  it('puts History beside "Your other works", once', () => {
    const head = host.querySelector('[data-home-other-works] .p4r1-library-head');
    expect(text(head?.querySelector('.fr-home-eyebrow'))).toBe('Your other works');
    expect(Array.from(host.querySelectorAll('button')).filter((b) => text(b) === 'History')).toHaveLength(1);
    expect(head?.querySelector('button')?.textContent).toBe('History');
  });
});

describe('one header on Home', () => {
  const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');
  it('the Home bar names the room and carries the way home; the House band steps aside on Home', () => {
    const shell = read('app/writers-studio/full-redesign/Shell.tsx');
    expect(shell).toContain('data-home-room-name>Writer&rsquo;s Studio<');
    expect(shell).toContain("searchParams?.get('from') === 'house' ? '/house' : '/home'");
    const band = read('app/writers-studio/StudioHouseReturn.tsx');
    expect(band).toMatch(/if \(!mode \|\| mode === 'home'\) return null;/);
  });
});
