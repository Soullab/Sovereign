/**
 * The unchanged-proposal law (founder rulings 2026-12-01 and 2026-12-02): falsifiers for the pure
 * function, and pins for how the verdict travels. Behaviour on the real turn function is in
 * unchangedProposalRuntime.test.ts.
 *
 * ⛔ WHAT THESE TESTS MUST PROVE IS ABSENT, NOT JUST WHAT IS PRESENT:
 *   · a genuinely different candidate is NOT caught
 *   · a candidate differing only in whitespace, case or punctuation is NOT caught (exact bytes only)
 *   · a reorder of the same words is NOT caught (it is a real edit; this is the walk's case)
 *   · the verdict is never turned into a refusal of the turn: no reason code, no 409, no lost reply
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  evaluateUnchangedProposal,
  UNCHANGED_PROPOSAL_NOTE,
  type UnchangedProposalVerdict,
} from '../unchangedProposal';

const PASSAGE = 'When the fog lifted, the harbour was exactly as empty as she had feared.';
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('unchanged-proposal law · evaluateUnchangedProposal', () => {
  it('catches a candidate byte-identical to the passage, with a note for the stored reply', () => {
    const verdict = evaluateUnchangedProposal(PASSAGE, PASSAGE);
    expect(verdict).toEqual({ isUnchanged: true, note: UNCHANGED_PROPOSAL_NOTE });
  });

  it('the note is marked as the Studio’s, says no edit was added, and discloses no wording', () => {
    const caught = evaluateUnchangedProposal(PASSAGE, PASSAGE) as Extract<UnchangedProposalVerdict, { isUnchanged: true }>;
    expect(caught.note.startsWith('(Studio note: ')).toBe(true);
    expect(caught.note).toContain('no edit was added');
    expect(caught.note).toContain('nothing in the writing was changed');
    expect(caught.note).not.toContain('harbour');
    /* It may say only what the law knows. It cannot see the page, so it must not claim the page reads this. */
    expect(caught.note).not.toMatch(/as it (already )?stands|on your page/);
  });

  it('does not catch a reorder of the same words (a real edit)', () => {
    expect(evaluateUnchangedProposal(
      PASSAGE, 'The harbour was exactly as empty as she had feared when the fog lifted.',
    )).toEqual({ isUnchanged: false });
  });

  it.each([
    ['a trailing space', PASSAGE + ' '],
    ['a doubled inner space', PASSAGE.replace('fog lifted', 'fog  lifted')],
    ['a case change', PASSAGE.replace('When', 'when')],
    ['a punctuation change', PASSAGE.replace('lifted,', 'lifted')],
    ['a trailing newline', PASSAGE + '\n'],
  ])('does not catch %s: exact bytes only, no normalization', (_name, candidate) => {
    expect(evaluateUnchangedProposal(PASSAGE, candidate)).toEqual({ isUnchanged: false });
  });

  it('an empty passage and an empty candidate are identical, and are caught', () => {
    expect(evaluateUnchangedProposal('', '').isUnchanged).toBe(true);
  });

  it('a deletion to nothing is a change, and is not caught here', () => {
    expect(evaluateUnchangedProposal(PASSAGE, '')).toEqual({ isUnchanged: false });
  });
});

describe('unchanged-proposal law · how the verdict travels', () => {
  const turn = read('lib/manuscript/editorialRuntime/turn.ts');
  const route = read('app/api/writers-studio/editorial/turn/route.ts');
  const client = read('lib/writersStudio/rebuild/editorialCollaboration.ts');

  it('is measured against the frozen locus, inside the proposal branch, before the no-op law and before persistence', () => {
    const proposalGate = turn.indexOf("if (admission.outcome.kind === 'reply_with_proposal')");
    const unchangedGate = turn.indexOf('const unchanged = evaluateUnchangedProposal(');
    const noopGate = turn.indexOf('const noop = await detectNoopAdjustment({');
    const persistence = turn.indexOf('const persisted = await persistMaiaEditorialOutcome({');
    expect(proposalGate).toBeGreaterThan(-1);
    expect(unchangedGate).toBeGreaterThan(proposalGate);
    expect(noopGate).toBeGreaterThan(unchangedGate);
    expect(persistence).toBeGreaterThan(noopGate);
    expect(turn).toMatch(/evaluateUnchangedProposal\(\s*invocation\.locusText, admission\.outcome\.proposal\.replacementText\)/);
  });

  it('⛔ is never a refusal: no reason code anywhere, and the turn route has no 409 for it', () => {
    for (const src of [turn, route, client]) expect(src).not.toContain('unchanged_editorial_proposal');
    expect(turn).not.toMatch(/if \(unchanged\.isUnchanged\) return/);
  });

  it('what is persisted is the reply alone, and the other proposal laws are skipped for it', () => {
    expect(turn).toContain("outcome = { kind: 'reply_only', reply: `${admission.outcome.reply}\\n\\n${unchanged.note}` };");
    expect(turn).toContain("if (admission.outcome.kind === 'reply_with_proposal' && !withheld) {");
    expect(turn).toMatch(/memberId, invocation, outcome,/);
  });

  it('there is no side channel to forget: nothing called a notice travels beside the turn', () => {
    expect(route).not.toContain('notice: turn.notice');
    expect(client).not.toMatch(/body\?\.notice/);
  });
});
