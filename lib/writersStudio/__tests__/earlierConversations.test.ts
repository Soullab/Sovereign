import {
  earlierConversationsOffPage, reopenedEarlierAllows, passageExcerpt, EARLIER_CONVERSATION_NOTE,
} from '../earlierConversations';

const listed = (over: Partial<Parameters<typeof earlierConversationsOffPage>[0][number]> = {}) => ({
  threadId: 't1', locusText: 'The gate was shut.', standingWording: null,
  openedAt: '2026-12-01T10:00:00.000Z', lastSpokeAt: '2026-12-01T10:05:00.000Z', turnCount: 4, ...over,
});

describe('a chapter\'s earlier conversations whose words are no longer on the page', () => {
  const page = 'Marta walked up. The gate was closed. She waited.';

  it('lists a conversation whose passage the page no longer reads (the hand-corrected passage, walk 2026-12-05)', () => {
    const out = earlierConversationsOffPage([listed()], page);
    expect(out).toEqual([{ threadId: 't1', excerpt: 'The gate was shut.', lastSpokeAt: '2026-12-01T10:05:00.000Z', turnCount: 4 }]);
  });

  it('⛔ does not list a conversation whose passage IS on the page: selecting it offers it back, as before', () => {
    expect(earlierConversationsOffPage([listed({ locusText: 'The gate was closed.' })], page)).toEqual([]);
  });

  it('⛔ does not list a conversation whose own accepted edit stands on the page', () => {
    expect(earlierConversationsOffPage([listed({ standingWording: 'The gate was closed.' })], page)).toEqual([]);
  });

  it('⛔ does not list a conversation in which nothing was said', () => {
    expect(earlierConversationsOffPage([listed({ turnCount: 0, lastSpokeAt: null })], page)).toEqual([]);
    expect(earlierConversationsOffPage([listed({ turnCount: 0 })], page)).toEqual([]);
  });

  it('latest spoken first; nothing is chosen', () => {
    const out = earlierConversationsOffPage([
      listed({ threadId: 'old', lastSpokeAt: '2026-11-01T00:00:00.000Z' }),
      listed({ threadId: 'new', locusText: 'Another lost line.', lastSpokeAt: '2026-12-04T00:00:00.000Z' }),
    ], page);
    expect(out.map((c) => c.threadId)).toEqual(['new', 'old']);
  });

  it('the excerpt is the passage\'s own opening words, cut by code point, never invented', () => {
    expect(passageExcerpt('  two\n lines  ')).toBe('two lines');
    const long = `${'é'.repeat(100)}`;
    expect(Array.from(passageExcerpt(long)).length).toBe(81);
    expect(passageExcerpt(long).endsWith('…')).toBe(true);
  });
});

describe('a message may go to a reopened earlier conversation only on the writer\'s own terms', () => {
  it('the reopened conversation, with nothing held in the chapter', () => {
    expect(reopenedEarlierAllows('t1', 't1', false)).toBe(true);
  });
  it('⛔ not once the writer holds a passage: those words are a new passage, never sent into the earlier conversation', () => {
    expect(reopenedEarlierAllows('t1', 't1', true)).toBe(false);
  });
  it('⛔ not another conversation, and not when none was reopened', () => {
    expect(reopenedEarlierAllows('t1', 't2', false)).toBe(false);
    expect(reopenedEarlierAllows(null, 't1', false)).toBe(false);
    expect(reopenedEarlierAllows(null, undefined, false)).toBe(false);
  });
});

describe('the surfaces use it as written (source pins)', () => {
  const fs = require('fs') as typeof import('fs');
  const read = (p: string) => fs.readFileSync(require('path').join(process.cwd(), p), 'utf8') as string;
  const controller = read('app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx');
  const panel = read('app/dev/writers-studio-pc3-live/EditorialDancePanel.tsx');
  const room = read('app/dev/writers-studio-pc3-live/IsolatedEditorialRoom.tsx');

  it('⛔ a bind with no place is refused unless the writer reopened that conversation', () => {
    expect(controller).toContain("const reopened = options?.reopenedEarlier === true && !returnBinding;");
    expect(controller).toContain('if (!returnBinding && !reopened) {');
    /* Only one caller asks for it: the writer\'s own choice from the list. */
    expect(controller.match(/reopenedEarlier: true/g)).toHaveLength(1);
    expect(controller).toContain("bindEditorialThread(out.thread, { reopenedEarlier: true });");
  });
  it('the reopened conversation holds no passage, and a normal bind or a clear ends the state', () => {
    expect(controller).toContain('if (reopened) setSelectedPassage(null);');
    expect(controller).toContain('reopenedEarlierRef.current = reopened ? thread.threadId : null;');
    expect(controller).toMatch(/const clearEditorial = useCallback\(\(\) => \{\s+reopenedEarlierRef\.current = null;/);
  });
  it('⛔ MAIA is asked to reply only there, whatever the gesture asked for', () => {
    expect(controller).toContain("...(reopenedEarlier ? { proposalPolicy: 'reply_only' as const }");
  });
  it('only a conversation from the list for THIS chapter can be reopened', () => {
    expect(controller).toContain('|| earlierConversations?.sectionId !== focusId');
    expect(controller).toContain('|| !earlierConversations.items.some((c) => c.threadId === threadId)) return;');
  });
  it('the panel says what it is, and "Use it" and "Change it" are off with the reason', () => {
    expect(panel).toContain('data-stage-earlier-note');
    /* Merged with #2545 (2026-12-06): place-unconfirmed turns the same buttons off; both stay in one expression. */
    expect(panel).toContain('disabled={props.busy || Boolean(stageUsing) || !props.onUseVersion || postureBlocksEditorial || placeUnconfirmedNow || props.reopenedEarlier === true}');
    expect(panel).toContain('data-stage-change disabled={props.busy || props.revisionsPaused || placeUnconfirmedNow || props.reopenedEarlier === true}');
    expect(EARLIER_CONVERSATION_NOTE).toContain('nothing here can be applied');
  });
  it('⛔ the controller itself refuses to apply or save a version there, whatever surface asks', () => {
    const guard = 'if (reopenedEarlierRef.current !== null && reopenedEarlierRef.current === scopedEditorialThread.threadId) {';
    expect(controller.split(guard)).toHaveLength(3);
    const apply = controller.slice(controller.indexOf('const applyVersionById'), controller.indexOf('const applyVersionById') + 900);
    const save = controller.slice(controller.indexOf('const saveMemberRevisionForId'), controller.indexOf('const saveMemberRevisionForId') + 800);
    expect(apply).toContain(guard);
    expect(save).toContain(guard);
  });
  it('⛔ no other conversation\'s Undo is shown beside it', () => {
    expect(controller).toContain('if (reopened) setHeldApplicationThread(null);');
    expect(panel).toContain('const earlier = props.reopenedEarlier ? null : props.earlierThread ?? null;');
  });
  it('it comes back as a reopened conversation after the workspace is left and returned to, and a Work switch ends it', () => {
    expect(controller).toContain('reopenedEarlierId: reopenedEarlierRef.current,');
    expect(controller).toContain('previous.reopenedEarlierId === previous.thread.threadId');
    expect(controller.match(/reopenedEarlierRef\.current = null;/g)!.length).toBeGreaterThanOrEqual(3);
  });
  it('both places the view mounts the conversation are told it is reopened, and show what it WAS about', () => {
    const view = read('app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx');
    expect(view.match(/reopenedEarlier=\{props\.reopenedEarlier === true\}/g)).toHaveLength(2);
    expect(view.match(/currentText=\{props\.reopenedEarlier && props\.editorialThread \? props\.editorialThread\.locusText : currentText\}/g)).toHaveLength(2);
  });
  it('the list is the writer\'s to open: a button per conversation, under More', () => {
    expect(room).toContain('data-earlier-conversation={c.threadId}');
    expect(room).toContain('onClick={() => onReopenEarlier(c.threadId)}');
  });
});
