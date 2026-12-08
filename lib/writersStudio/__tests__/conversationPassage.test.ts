/**
 * What a passage conversation is about now (founder direction 2026-12-02: it continues across an accepted edit).
 * ⛔ What must be ABSENT: any text other than the original passage or the conversation's own STANDING applied wording.
 */
import { cardBaseFor, conversationIsAbout, PLACE_UNCONFIRMED_NOTE, placeUnconfirmedBinding, placeUnconfirmedWording, standingAppliedWording, type ConversationForPassage } from '../conversationPassage';

const ORIGINAL = 'The harbour woke slowly,';
const APPLIED = 'The harbour woke slowly, boat by boat,';
const LATER = 'The harbour woke, boat by boat,';

const thread = (application: ConversationForPassage['application']): ConversationForPassage => ({
  locusText: ORIGINAL,
  versions: [{ id: 'v1', wording: APPLIED }, { id: 'v2', wording: LATER }],
  application,
});
const live = { versionId: 'v1', undone: false, canUndo: true };

describe('conversationIsAbout', () => {
  it('its original passage, always', () => {
    expect(conversationIsAbout(thread(null), ORIGINAL)).toBe(true);
    expect(conversationIsAbout(thread(live), ORIGINAL)).toBe(true);
  });

  it('the wording its own standing edit put on the page', () => {
    expect(standingAppliedWording(thread(live))).toBe(APPLIED);
    expect(conversationIsAbout(thread(live), APPLIED)).toBe(true);
  });

  it('⛔ not a proposal the writer never applied, even the latest one', () => {
    expect(conversationIsAbout(thread(live), LATER)).toBe(false);
    expect(conversationIsAbout(thread(null), APPLIED)).toBe(false);
  });

  it('⛔ not an edit that was undone', () => {
    expect(standingAppliedWording(thread({ ...live, undone: true, canUndo: false }))).toBeNull();
    expect(conversationIsAbout(thread({ ...live, undone: true, canUndo: false }), APPLIED)).toBe(false);
  });

  it('an accepted edit still stands when it can no longer be undone: the same record the server reads', () => {
    expect(standingAppliedWording(thread({ ...live, canUndo: false }))).toBe(APPLIED);
    expect(conversationIsAbout(thread({ ...live, canUndo: false }), APPLIED)).toBe(true);
    expect(cardBaseFor(thread({ ...live, canUndo: false }), 'v2')).toBe(APPLIED);
  });

  it('⛔ not an edit the server found is not where it was put (changed by hand, or identical words elsewhere)', () => {
    expect(standingAppliedWording(thread({ ...live, atItsPlace: false }))).toBeNull();
    expect(conversationIsAbout(thread({ ...live, atItsPlace: false }), APPLIED)).toBe(false);
    expect(cardBaseFor(thread({ ...live, atItsPlace: false }), 'v2')).toBe(ORIGINAL);
    /* ...and one the server found in place, or could not place for want of a snapshot, stands. */
    expect(standingAppliedWording(thread({ ...live, atItsPlace: true }))).toBe(APPLIED);
    expect(standingAppliedWording(thread(live))).toBe(APPLIED);
  });

  it('⛔ not an application naming a version this conversation does not hold', () => {
    expect(conversationIsAbout(thread({ ...live, versionId: 'elsewhere' }), APPLIED)).toBe(false);
  });

  it.each([
    ['a near match', 'The harbour woke slowly, boat by boat'],
    ['a case difference', APPLIED.toLowerCase()],
    ['the whole sentence around it', `${APPLIED} and the salt on the rails caught the first light.`],
    ['empty text', ''],
  ])('⛔ not %s', (_name, text) => {
    expect(conversationIsAbout(thread(live), text)).toBe(false);
  });

  it('no conversation is about nothing', () => {
    expect(conversationIsAbout(null, ORIGINAL)).toBe(false);
    expect(conversationIsAbout(undefined, ORIGINAL)).toBe(false);
  });

  it('a thread with no application field at all (the Studio’s own optional shape) is about its original only', () => {
    const bare: ConversationForPassage = { locusText: ORIGINAL, versions: [{ id: 'v1', wording: APPLIED }] };
    expect(conversationIsAbout(bare, ORIGINAL)).toBe(true);
    expect(conversationIsAbout(bare, APPLIED)).toBe(false);
  });
});

describe('cardBaseFor: what an edit card shows as changing', () => {
  it('nothing stands: every card compares against the original passage', () => {
    expect(cardBaseFor(thread(null), 'v1')).toBe(ORIGINAL);
    expect(cardBaseFor(thread({ ...live, undone: true, canUndo: false }), 'v2')).toBe(ORIGINAL);
  });

  it('an edit stands: another version would replace the standing wording, so its card compares against that', () => {
    expect(cardBaseFor(thread(live), 'v2')).toBe(APPLIED);
  });

  it('the standing version’s own card still compares against the original it replaced', () => {
    expect(cardBaseFor(thread(live), 'v1')).toBe(ORIGINAL);
  });

  it('⛔ the section no longer reads the standing wording (changed by hand): the card compares against the original, as the server will', () => {
    expect(cardBaseFor(thread(live), 'v2', `Morning. ${APPLIED} and on.`)).toBe(APPLIED);
    expect(cardBaseFor(thread(live), 'v2', 'Morning. The harbour woke slowly, boat after boat, and on.')).toBe(ORIGINAL);
  });

  it('the standing wording is on the page twice: still the base, as on the server, where "Use it" is then refused as ambiguous', () => {
    expect(cardBaseFor(thread(live), 'v2', `${APPLIED} and again ${APPLIED}`)).toBe(APPLIED);
  });

  /* Walk 2026-12-03, item 4: "Use it" applies the writer's own COPY of MAIA's version, so the card on screen is not the
     applied id. It read "No change to your words". */
  describe('the card of the wording that was used, when the applied version is a copy of it', () => {
    const copied: ConversationForPassage = {
      locusText: ORIGINAL,
      versions: [{ id: 'maia-1', wording: APPLIED }, { id: 'copy-1', wording: APPLIED }, { id: 'maia-2', wording: LATER }],
      application: { versionId: 'copy-1', undone: false, canUndo: true, atItsPlace: true },
    };
    it('compares against what the edit replaced, not against the page it produced', () => {
      expect(cardBaseFor(copied, 'maia-1', `Morning. ${APPLIED} and on.`)).toBe(ORIGINAL);
      expect(cardBaseFor(copied, 'copy-1', `Morning. ${APPLIED} and on.`)).toBe(ORIGINAL);
    });
    it('a second accepted edit replaced the first: the server names the words it replaced', () => {
      const second: ConversationForPassage = {
        ...copied,
        versions: [...copied.versions, { id: 'copy-2', wording: LATER }],
        application: { versionId: 'copy-2', undone: false, canUndo: true, atItsPlace: true, replacedText: APPLIED },
      };
      expect(cardBaseFor(second, 'maia-2', `Morning. ${LATER} and on.`)).toBe(APPLIED);
      /* ...and the earlier card now shows what using it again would change. */
      expect(cardBaseFor(second, 'maia-1', `Morning. ${LATER} and on.`)).toBe(LATER);
    });
    it('the used wording was changed by hand afterwards: its card still shows what using it changed', () => {
      const moved: ConversationForPassage = {
        ...copied,
        versions: [...copied.versions, { id: 'copy-2', wording: LATER }],
        application: { versionId: 'copy-2', undone: false, canUndo: false, atItsPlace: false, replacedText: APPLIED },
      };
      expect(cardBaseFor(moved, 'maia-2', 'Morning. Something else entirely.')).toBe(APPLIED);
    });
    it('⛔ another version is still measured against the wording that stands', () => {
      expect(cardBaseFor(copied, 'maia-2', `Morning. ${APPLIED} and on.`)).toBe(APPLIED);
    });
  });

  it('no conversation, no base', () => {
    expect(cardBaseFor(null, 'v1')).toBeNull();
  });
});

/* Walk 2026-12-04 (#1800 comment 7426112830): the text around an untouched passage changed; the conversation was lost. */
describe('the place is unconfirmed because the text around the passage changed', () => {
  const unconfirmed = { versionId: 'v1', undone: false, canUndo: false, atItsPlace: false, placeUnconfirmed: true };

  it('the conversation is still about that wording: it is given back, to read and to talk in', () => {
    expect(placeUnconfirmedWording(thread(unconfirmed))).toBe(APPLIED);
    expect(conversationIsAbout(thread(unconfirmed), APPLIED)).toBe(true);
    expect(conversationIsAbout(thread(unconfirmed), ORIGINAL)).toBe(true);
  });

  it('⛔ it is not the passage for any act: nothing stands, and no card is drawn against it', () => {
    expect(standingAppliedWording(thread(unconfirmed))).toBeNull();
    /* Another version's card falls back to the original passage, as it does for every place the page is not known. */
    expect(cardBaseFor(thread(unconfirmed), 'v2', `Dawn. ${APPLIED} and on.`)).toBe(ORIGINAL);
  });

  it('⛔ not when the passage really changed (the server did not say the wording is there once)', () => {
    const changed = { versionId: 'v1', undone: false, canUndo: false, atItsPlace: false };
    expect(placeUnconfirmedWording(thread(changed))).toBeNull();
    expect(conversationIsAbout(thread(changed), APPLIED)).toBe(false);
  });

  it('⛔ not an undone edit, not another version, not a version the conversation does not hold', () => {
    expect(placeUnconfirmedWording(thread({ ...unconfirmed, undone: true }))).toBeNull();
    expect(conversationIsAbout(thread(unconfirmed), LATER)).toBe(false);
    expect(placeUnconfirmedWording(thread({ ...unconfirmed, versionId: 'nope' }))).toBeNull();
  });

  it('⛔ "at its place" wins if a record ever carried both', () => {
    expect(placeUnconfirmedWording(thread({ ...unconfirmed, atItsPlace: true }))).toBeNull();
  });

  it('the Studio\'s note says what the Studio found, blames nothing, and names the way on where it is', () => {
    expect(PLACE_UNCONFIRMED_NOTE).toContain('The text around these words is not as it was');
    expect(PLACE_UNCONFIRMED_NOTE).not.toMatch(/you changed|changed the passage|changed this passage|you have changed/i);
    expect(PLACE_UNCONFIRMED_NOTE).toContain('“Start a new conversation” under More');
    expect(PLACE_UNCONFIRMED_NOTE).toContain('still yours');
  });

  describe('giving the conversation back (the bind decision)', () => {
    const body = `Dawn. ${APPLIED} and then on.`;
    it('the writer holds exactly the wording, once on the page: bound where their selection is', () => {
      expect(placeUnconfirmedBinding(thread(unconfirmed), APPLIED, body)).toEqual({
        text: APPLIED, start: 'Dawn. '.length, end: 'Dawn. '.length + APPLIED.length });
    });
    it('offsets are code points, not code units', () => {
      const out = placeUnconfirmedBinding(thread(unconfirmed), APPLIED, `😀 ${APPLIED}`);
      expect(out).toMatchObject({ start: 2, end: 2 + Array.from(APPLIED).length });
    });
    it('⛔ nothing held: not bound; nothing is selected for the writer', () => {
      expect(placeUnconfirmedBinding(thread(unconfirmed), null, body)).toBeNull();
    });
    it('⛔ other words held, even part of the wording or the original: not bound', () => {
      expect(placeUnconfirmedBinding(thread(unconfirmed), APPLIED.slice(4), body)).toBeNull();
      expect(placeUnconfirmedBinding(thread(unconfirmed), ORIGINAL, body)).toBeNull();
      expect(placeUnconfirmedBinding(thread(unconfirmed), LATER, body)).toBeNull();
    });
    it('⛔ the wording is on the page twice, or gone: not bound', () => {
      expect(placeUnconfirmedBinding(thread(unconfirmed), APPLIED, `${APPLIED} ${APPLIED}`)).toBeNull();
      expect(placeUnconfirmedBinding(thread(unconfirmed), APPLIED, 'Something else entirely.')).toBeNull();
    });
    it('⛔ a conversation that is not in this state is never bound this way', () => {
      expect(placeUnconfirmedBinding(thread(live), APPLIED, body)).toBeNull();
      expect(placeUnconfirmedBinding(thread({ ...unconfirmed, undone: true }), APPLIED, body)).toBeNull();
      expect(placeUnconfirmedBinding(null, APPLIED, body)).toBeNull();
    });
  });

  describe('the surfaces use it as written (source pins)', () => {
    const fs = require('fs') as typeof import('fs');
    const read = (p: string) => fs.readFileSync(require('path').join(process.cwd(), p), 'utf8') as string;
    it('the controller binds by the pure rule, with what the writer holds in this section', () => {
      const src = read('app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx');
      expect(src).toContain('placeUnconfirmedBinding(thread, heldHere, live)');
      expect(src).toContain("{ source: 'place_unconfirmed' as const, ...unconfirmedPlace }");
    });
    it('the panel shows the note on the used card and disables "Use it" on every other card in this state', () => {
      const src = read('app/dev/writers-studio-pc3-live/EditorialDancePanel.tsx');
      expect(src).toContain('{applied && placeUnconfirmedNow ? (');
      expect(src).toContain('data-stage-place-unconfirmed');
      /* Merged with #2550 (2026-12-06): the same expression also turns it off in a reopened earlier conversation. */
      expect(src).toContain('disabled={props.busy || Boolean(stageUsing) || !props.onUseVersion || postureBlocksEditorial || placeUnconfirmedNow || props.reopenedEarlier === true}');
      expect(src).toContain("application.placeUnconfirmed === true && application.atItsPlace !== true");
    });
    it('"Change it" asks for another version, which cannot be offered in this state, so it is disabled too', () => {
      const src = read('app/dev/writers-studio-pc3-live/EditorialDancePanel.tsx');
      expect(src).toContain('data-stage-change disabled={props.busy || props.revisionsPaused || placeUnconfirmedNow || props.reopenedEarlier === true}');
      /* ⛔ Talking and "Keep mine" stay open: the conversation is the writer's to continue. */
      expect(src).toContain('data-stage-talk disabled={props.busy}');
      expect(src).toContain('data-stage-keep disabled={props.busy}');
    });
  });
});
