import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

describe('Writer Studio editorial latitude experience', () => {
  const room = read('app/dev/writers-studio-pc3-live/IsolatedEditorialRoom.tsx');
  const dance = read('app/dev/writers-studio-pc3-live/EditorialDancePanel.tsx');
  const controller = read('app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx');
  const scope = read('lib/manuscript/editorialScope/contract.ts');

  it('makes light-to-heavy edit authority visible in writer language', () => {
    /* The names moved to one shared module so refusals use the same words as the slider (walk 2026-12-03). */
    const strength = read('lib/writersStudio/editStrength.ts');
    expect(strength).toContain("1: 'Light'");
    expect(strength).toContain("5: 'Heavy'");
    expect(room).toContain("import { EDIT_STRENGTH_LABEL } from '@/lib/writersStudio/editStrength';");
    expect(room).toContain('Light stays close to your wording. Heavy allows a larger recast.');
    expect(room).toContain('Your voice remains the reference');
  });

  it('keeps paragraph removal separate from edit strength', () => {
    expect(room).toContain('Allow paragraph-removal proposals');
    expect(room).toContain('Separate permission; never implied by the slider.');
    expect(scope).toContain('mayRemoveParagraphs: false');
  });

  it('keeps explanation depth separate from proposal scope', () => {
    // Depth and an explicit edit request travel as structured, server-owned
    // fields; the stored author turn carries only the author's own words.
    expect(controller).toContain('const exactWords = text;');
    expect(controller).toContain('responseDepth: editorialDepth');
    expect(controller).not.toContain('editorialDirective(editorialDepth)');
    expect(controller).not.toContain('The writer explicitly requested proposed wording in this turn.');
    expect(controller).toContain('mayProposeImmediately: mayProposeImmediately || proposalRequested');
    expect(controller).toContain('latitude: editLatitude');
    expect(controller).toContain('mayRemoveParagraphs');
    expect(scope).toContain('judgeProposalScope');
  });

  it('makes every proposed edit inspectable and adjustable', () => {
    expect(dance).toContain('Changed words');
    expect(dance).toContain('wordDiff');
    expect(dance).toContain('<del key={index}>');
    expect(dance).toContain('<ins key={index}>');
    expect(dance).toContain('What changed');
    expect(dance).toContain('Reader effect');
    expect(dance).toContain('What I protected');
    expect(dance).toContain('Make it lighter');
    expect(dance).toContain('Keep more of mine');
    expect(dance).toContain('Go a little further');
    expect(dance).toContain('Another option');
    expect(dance).toContain('Restore a part');
    expect(dance).toContain('Treat reader effect as a hypothesis');
    expect(dance).toContain('Original passage:');
    expect(dance).toContain('Currently selected proposal:');
    expect(dance).toContain('The adjusted proposal must differ meaningfully from the currently selected proposal.');
    expect(dance).toContain('If no meaningful adjustment in the requested direction is possible, reply without a new proposal and explain why.');
    expect(dance).toContain('MAIA’s latest response');
    expect(dance).toContain('data-editorial-latest-response');
    expect(dance).toContain("{ proposalPolicy: 'allow', proposalRequested: true }");
    expect(controller).toContain('requestOptions?: { proposalPolicy?: ProposalPolicy; proposalRequested?: boolean; displayText?: string; teachingAnchor?: TeachingAnchor; turnShape?: TurnShape; passageAct?: PassageAct; origin?: ArrivalOriginRef; exampleOrigin?: ExampleOriginRef }');
    // The send outcome reaches the panel so a failed send keeps the writer's words (#1800 P0).
    expect(controller).toContain('onSendEditorial={(text, options) => sendEditorial(text, options)}');
    expect(dance).toContain('{postureGate}');
    expect(dance).toContain('disabled={props.busy || postureBlocksEditorial}');
  });

  it('fails closed when MAIA proposes beyond the chosen latitude', () => {
    /* Still closed: the too-big proposal is never shown or applied. Founder 2026-12-15: MAIA offers to go further, and only the
       writer's own "yes" asks again (editFurtherOffer.test.ts). */
    expect(controller).toContain('editFurtherOffer(latitudeForTurn, outcome.scope.wouldPassAtLatitude)');
    expect(controller).toContain('Nothing was changed.');
    expect(scope).toContain('the Studio asks them first whether to see it'); // the scope check still holds it; the writer is asked
  });
});
