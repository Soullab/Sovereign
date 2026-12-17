/** @jest-environment jsdom */
/**
 * Dead-end regressions on the mounted Write view (2026-11-03 investigation):
 *  - "Suggest an edit" must tell the server the writer asked for wording.
 *  - Passage actions with no Living Work must say why instead of doing nothing.
 *  - Passage actions while a gate is open are HELD, never dropped or sent early.
 * Actual canonical Write-view integration, fictional Work and inert providers.
 * Child Shell/WriteRoom UI frames are stubs only; Craft, focus and MAIA
 * components are real. This is NOT an authenticated app/server witness.
 */
import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { wordsAfterReturn } from '@/app/dev/writers-studio-pc3-live/NotebookTalkLine';
import { P4R1Pc3WriteEditView, type Pc3HeldPassage, type P4R1Pc3WriteEditViewProps } from '@/app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView';

jest.mock('@/app/writers-studio/full-redesign/Shell', () => ({
  Shell: ({ mode, work, maia }: { mode: string; work: React.ReactNode; maia?: React.ReactNode }) =>
    <div data-fiction-shell data-fiction-studio-mode={mode}><main data-fiction-work>{work}</main><aside data-fiction-maia>{maia}</aside></div>,
}));
jest.mock('@/app/writers-studio/full-redesign/WriteRoom', () => ({
  WriteRoom: ({ fixture }: { fixture: { currentChapterId: string; paragraphs: string[] } }) =>
    <div data-write-editor data-section-id={fixture.currentChapterId}>
      {fixture.paragraphs.join('\n\n')}
    </div>,
  WriteManuscriptRail: () => <div data-fiction-rail>Fictional manuscript rail</div>,
}));
jest.mock('@/app/writers-studio/canvas/WorkConversation', () => ({
  __esModule: true, default: () => <p>Fictional conversation disabled</p>,
}));
jest.mock('@/app/writers-studio/insight/RevisionDesk', () => ({
  __esModule: true, default: () => null,
}));
jest.mock('@/app/writers-studio/insight/InsightReadings', () => ({
  __esModule: true, default: () => null,
}));
jest.mock('@/app/dev/writers-studio-pc3-live/IsolatedEditorialRoom', () => ({
  __esModule: true, default: ({ children }: { children: React.ReactNode }) =>
    <section data-fiction-isolated>{children}</section>,
}));
jest.mock('@/app/dev/writers-studio-pc3-live/P4R1FocusMaterials', () => ({
  __esModule: true, default: () => null,
}));
jest.mock('@/app/dev/writers-studio-pc3-live/P4R1BlankWritingArrival', () => ({
  __esModule: true, default: () => null,
}));
const mockTaken: Array<{ key: number; label: string }> = [];
jest.mock('@/app/dev/writers-studio-pc3-live/EditorialDancePanel', () => ({
  __esModule: true,
  default: (p: { requestedAct?: { key: number; label: string } | null }) => {
    if (p.requestedAct && !mockTaken.some((t) => t.key === p.requestedAct!.key)) mockTaken.push(p.requestedAct);
    return <div data-fiction-dance data-held-act={p.requestedAct?.label ?? ''} />;
  },
}));
jest.mock('@/app/dev/writers-studio-pc3-live/ObservationManuscriptLayer', () => ({
  __esModule: true, default: () => null,
}));
jest.mock('@/app/dev/writers-studio-pc3-live/RevisionManuscriptLayer', () => ({
  __esModule: true, default: () => null,
}));

const taken = mockTaken as unknown as Array<Record<string, any>>;
const original = 'The old red boat rests near the quiet river.';
const second = 'The next fictional passage waits beyond the bridge.';
const manuscript = original + '\n\n' + second;
const section = {
  draftSectionId: 'fiction-section',
  sourceSectionId: null,
  position: 0,
  heading: 'Fictional chapter',
  headingDepth: 1,
  headingSignal: null,
  body: manuscript,
  editable: true,
};
const proposal = {
  id: 'fiction-version',
  author: 'maia' as const,
  wording: 'The new blue ship rests near the quiet river.',
  supersedes: null,
  rationale: 'A made-up craft suggestion.',
};
const thread = {
  threadId: 'fiction-thread',
  chainId: 'fiction-chain',
  locusText: original,
  targetSectionId: section.draftSectionId,
  sectionLabel: 'Fictional chapter',
  legacyLocus: false,
  turns: [],
  versions: [proposal],
  headVersionId: proposal.id,
};
const fictionalWork = {
  id: 'fiction-work', title: 'Fictional manuscript', purpose: null,
  form: 'Book', stage: 'writing' as const, manuscriptState: 'partial-manuscript' as const,
  createdAt: '2026-10-19T12:00:00Z', updatedAt: '2026-10-19T12:00:00Z',
  expressions: [], materials: [],
};


type Overrides = Partial<{
  work: unknown; maiaRelationship: unknown; sessionPosture: { resolved: boolean; sanctuary: boolean }; onMode: unknown;
  editorialBusy: boolean;
}>;

/* jsdom has no CSS.escape; the Studio's place-keeping uses it. */
if (!(globalThis as any).CSS?.escape) (globalThis as any).CSS = { ...(globalThis as any).CSS, escape: (v: string) => v };

describe('Write view dead ends', () => {
  let node: HTMLDivElement;
  let root: Root;
  let onSend: jest.Mock;
  let overrides: Overrides;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ x: 120, y: 100, width: 260, height: 20,
        left: 120, right: 380, top: 100, bottom: 120, toJSON: () => ({}) }),
    });
    window.sessionStorage.clear();
    node = document.createElement('div');
    document.body.appendChild(node);
    root = createRoot(node);
    onSend = jest.fn();
    mockTaken.length = 0;
    overrides = {};
  });
  afterEach(() => {
    act(() => root.unmount());
    node.remove();
    window.getSelection()?.removeAllRanges();
  });

  function Fixture() {
    const [held, setHeld] = useState<Pc3HeldPassage | null>(null);
    const [workspaceOpen, setWorkspaceOpen] = useState(false);
    const writing = {
      sections: [section], activeId: section.draftSectionId, active: section,
      activeBody: manuscript, statusOf: () => 'saved' as const,
      edit: jest.fn(), editSection: jest.fn(), captureForUnmount: () => true,
      bodyOf: () => manuscript, goToSection: jest.fn(),
      hasUnsavedWork: () => false, currentRevisionId: () => 1,
      flushPending: jest.fn(),
    };
    const props = {
      context: { manuscriptId: 'fiction-manuscript', title: 'Fictional', version: 1, sections: [section] },
      writing, work: 'work' in overrides ? overrides.work : fictionalWork,
      appearance: 'day', pathname: '/writers-studio',
      initialSearch: '?m=fiction-work', initial: section.draftSectionId,
      focusId: section.draftSectionId, held,
      onFocusSection: jest.fn(),
      onHoldPassage: (s: typeof section, start: number, end: number, text: string) => setHeld({
        draftSectionId: s.draftSectionId, start, end, text, revisionNumber: 1,
      }),
      onMode: (overrides.onMode as never) ?? jest.fn(), workspaceOpen,
      carriedInsight: null, carriedInsightReturnMode: null, attentionReturnItemId: null,
      lineageReturnChapterId: null, lineageReturnCandidateId: null, workspaceInsight: null,
      editorialThread: { ...thread }, relationshipChoices: [],
      maiaRelationship: 'maiaRelationship' in overrides ? overrides.maiaRelationship : { id: 'rel-1' },
      maiaRelationshipChoices: [], maiaRelationshipPhase: 'ready', maiaRelationshipBusy: false,
      maiaRelationshipMessage: null, carrySourceAvailable: false,
      carryChooser: { kind: 'closed' }, selectedCarrySource: null,
      suggestedVersion: proposal, appliedVersionId: null, editorialDraft: '',
      editorialDepth: 'direct', editLatitude: 1,
      mayRemoveParagraphs: false, mayProposeImmediately: false,
      voiceNotice: null, sessionPosture: overrides.sessionPosture ?? { resolved: true, sanctuary: false },
      onChooseSessionPosture: jest.fn(), editorialBusy: overrides.editorialBusy ?? false,
      adoptionBusy: false, memberVersionBusy: false, editorialFailure: null,
      adoptionOutcome: null, undoMessage: null, lastMaiaEditorialTurn: null,
      onOpenWorkspace: () => setWorkspaceOpen(true),
      onDismissCarriedInsight: jest.fn(),
      onCloseWorkspace: () => setWorkspaceOpen(false),
      onReturnToStartingPassage: jest.fn(), canReturnToStartingPassage: false,
      onDepth: jest.fn(), onInstruction: jest.fn(), onSendEditorial: onSend,
      onSelectVersion: jest.fn(), onApply: jest.fn(), onUndo: jest.fn(),
      onSaveMember: async () => true,
      onKeep: jest.fn(), onLatitude: jest.fn(), onMayRemoveParagraphs: jest.fn(),
      onMayProposeImmediately: jest.fn(), onReviseInsight: jest.fn(),
      onChoosePassage: jest.fn(), onChooseRelationship: jest.fn(),
      onBeginMaiaRelationship: jest.fn(), onChooseMaiaRelationship: jest.fn(),
      onLeaveMaiaRelationship: jest.fn(), onOpenCarryChooser: jest.fn(),
      onCloseCarryChooser: jest.fn(), onSelectCarrySource: jest.fn(),
      onRemoveCarrySource: jest.fn(),
    } as unknown as P4R1Pc3WriteEditViewProps;
    return <P4R1Pc3WriteEditView {...props} />;
  }
  function mount(next: Overrides = {}) {
    overrides = next;
    act(() => root.render(<Fixture />));
  }
  function selectExactPassage() {
    const editor = node.querySelector('[data-write-editor]')!;
    const text = editor.firstChild!;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, original.length);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    act(() => { (document.querySelector('[data-write-editor]') as HTMLElement).dispatchEvent(new Event('pointerdown', { bubbles: true })); }); // the writer's own gesture
    act(() => document.dispatchEvent(new Event('selectionchange')));
  }
  function say(words: string) {
    const line = document.querySelector<HTMLTextAreaElement>('.nb-talk textarea')!;
    expect(line).not.toBeNull();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(line, words);
      line.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => { line.form!.requestSubmit(); });
  }
  const held = () => node.querySelector('[data-fiction-dance]')?.getAttribute('data-held-act');
  const reason = () => document.querySelector('.nb-talk-status')?.textContent ?? '';
  const askMaia = () => document.querySelector<HTMLButtonElement>('[data-ask-maia]');

  // Founder 2026-12-14 (replaces the menu half of the 2026-11-05 doors ruling): highlight, tap, talk. One "Ask MAIA" beside the
  // words, one line to speak or type in. The laws the old menu carried are pinned here on what replaced it.

  it('selecting shows one Ask MAIA and no menu; nothing is sent', () => {
    mount();
    selectExactPassage();
    expect(document.querySelectorAll('[data-ask-maia]')).toHaveLength(1);
    expect(askMaia()!.textContent).toBe('Ask MAIA');
    expect(document.querySelector('.p4r1-selection-menu')).toBeNull();
    expect(onSend).not.toHaveBeenCalled();
  });

  it('a selection the Studio restores by itself offers nothing until the writer touches the page', () => {
    mount();
    const range = document.createRange();
    range.selectNodeContents(node.querySelector('[data-write-editor]')!);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    act(() => document.dispatchEvent(new Event('selectionchange')));
    expect(askMaia()).toBeNull();
  });

  it('tapping brings the exact words into the conversation, asks what to explore, and sends nothing', () => {
    mount();
    selectExactPassage();
    act(() => askMaia()!.click());
    expect(node.querySelector('[data-selected-passage] blockquote')?.textContent).toBe(original);
    expect(node.querySelector('[data-passage-invite]')?.textContent).toBe('What would you like to explore?');
    expect(askMaia()).toBeNull();
    expect(onSend).not.toHaveBeenCalled();
    expect(held() ?? '').toBe('');
  });

  it('what the writer says about the passage reaches its conversation exactly as typed', () => {
    mount();
    selectExactPassage();
    act(() => askMaia()!.click());
    say('Cut the last clause and see if it still lands.');
    expect(taken).toHaveLength(1);
    expect(taken[0]).toMatchObject({ prompt: 'Cut the last clause and see if it still lands.', options: { turnShape: 'conversation' } });
  });

  it('asking straight from the selection works too, after the browser has dropped the selection', () => {
    mount();
    selectExactPassage();
    say('Make it quieter.');
    expect(taken[0]).toMatchObject({ prompt: 'Make it quieter.' });
  });

  it('"show me an edit" in plain words asks for wording; "teach me" asks for teaching and no wording', () => {
    mount();
    selectExactPassage();
    say('Show me an edit');
    expect(taken[0]).toMatchObject({ prompt: 'Show me an edit', options: { proposalPolicy: 'allow', proposalRequested: true } });
    say('Teach me the craft');
    expect(taken[1]).toMatchObject({ depth: 'learning', options: { proposalPolicy: 'reply_only', teachingAnchor: 'passage' } });
  });

  it('an empty line sends nothing', () => {
    mount();
    selectExactPassage();
    say('   ');
    expect(taken).toHaveLength(0);
    expect(onSend).not.toHaveBeenCalled();
  });

  it('with no Living Work, says why, keeps the writer’s words, and sends nothing', () => {
    mount({ work: null });
    selectExactPassage();
    say('Make it quieter.');
    expect(reason()).toContain('Living Work');
    expect(document.querySelector<HTMLTextAreaElement>('.nb-talk textarea')!.value).toBe('Make it quieter.');
    expect(taken).toHaveLength(0);
    expect(onSend).not.toHaveBeenCalled();
  });

  it('the no-Living-Work reason carries an action that goes to Home, where a Work is declared', () => {
    const onMode = jest.fn();
    mount({ work: null, onMode });
    selectExactPassage();
    act(() => askMaia()!.click());
    const go = document.querySelector('[data-open-home-to-declare]') as HTMLButtonElement | null;
    expect(go).not.toBeNull();
    act(() => go!.click());
    expect(onMode).toHaveBeenCalledWith('home');
  });

  it.each([
    ['the MAIA relationship is not begun', { maiaRelationship: null }],
    ['the privacy posture is unanswered', { sessionPosture: { resolved: false, sanctuary: false } }],
  ] as Array<[string, Overrides]>)('the view never sends by itself while %s: the words go to the panel that holds them', (_why, over) => {
    mount(over);
    selectExactPassage();
    say('Make it quieter.');
    expect(onSend).not.toHaveBeenCalled();
    expect(held()).toBe('Make it quieter.');
  });

  it('⭐ MUST FAIL IF a question about a passage leaves a private session: it stays in the line, with the reason', () => {
    mount({ sessionPosture: { resolved: true, sanctuary: true } });
    selectExactPassage();
    say('Make it quieter.');
    expect(onSend).not.toHaveBeenCalled();
    expect(taken).toHaveLength(0);
    expect(reason()).toContain('private');
    expect(document.querySelector<HTMLTextAreaElement>('.nb-talk textarea')!.value).toBe('Make it quieter.');
    expect(document.querySelector('.nb-talk-mic')).toBeNull();
  });

  it('while MAIA is mid-reply the words wait in the line, unsent and unlost', () => {
    mount({ editorialBusy: true });
    selectExactPassage();
    act(() => askMaia()!.click());
    say('Make it quieter.');
    expect(onSend).not.toHaveBeenCalled();
    expect(taken).toHaveLength(0);
    expect(document.querySelector<HTMLTextAreaElement>('.nb-talk textarea')!.value).toBe('Make it quieter.');
  });
});

describe('a question that comes back', () => {
  it('never loses what the writer typed since, and is never lost itself', () => {
    expect(wordsAfterReturn('', 'first')).toBe('first');
    expect(wordsAfterReturn('second', 'first')).toBe('first\nsecond');
    expect(wordsAfterReturn('first', 'first')).toBe('first');
  });
});
