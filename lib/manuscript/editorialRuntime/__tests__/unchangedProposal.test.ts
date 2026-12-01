/**
 * The unchanged-proposal law (founder ruling 2026-12-01, #1800 comment 7326127161): falsifiers.
 *
 * ⛔ WHAT THESE TESTS MUST PROVE IS ABSENT, NOT JUST WHAT IS PRESENT:
 *   · a genuinely different candidate is NOT refused
 *   · a candidate differing only in whitespace, case or punctuation is NOT refused (exact bytes only)
 *   · a reorder of the same words is NOT refused (it is a real edit; this is the walk's case)
 * and that the seam sits before the no-op law and before anything is persisted, and that the
 * refusal reaches the writer as a result in their terms, not as a server fault.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  evaluateUnchangedProposal,
  UNCHANGED_PROPOSAL_DETAIL,
  type UnchangedProposalVerdict,
} from '../unchangedProposal';

const PASSAGE = 'When the fog lifted, the harbour was exactly as empty as she had feared.';
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('unchanged-proposal law · evaluateUnchangedProposal', () => {
  it('refuses a candidate byte-identical to the writer’s passage', () => {
    const verdict = evaluateUnchangedProposal(PASSAGE, PASSAGE);
    expect(verdict.isUnchanged).toBe(true);
    const refused = verdict as Extract<UnchangedProposalVerdict, { isUnchanged: true }>;
    expect(refused.reason).toBe('unchanged_editorial_proposal');
    expect(refused.detail).toBe(UNCHANGED_PROPOSAL_DETAIL);
  });

  it('the refusal says nothing was changed and does not disclose the wording', () => {
    const refused = evaluateUnchangedProposal(PASSAGE, PASSAGE) as Extract<UnchangedProposalVerdict, { isUnchanged: true }>;
    expect(refused.detail).toContain('Nothing in your writing was changed');
    expect(refused.detail).not.toContain('harbour');
    /* It may say only what the law knows. It cannot see the page, so it must not claim the page reads this. */
    expect(refused.detail).not.toMatch(/as it (already )?stands|on your page/);
  });

  it('does not refuse a reorder of the same words (a real edit)', () => {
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
  ])('does not refuse %s: exact bytes only, no normalization', (_name, candidate) => {
    expect(evaluateUnchangedProposal(PASSAGE, candidate)).toEqual({ isUnchanged: false });
  });

  it('an empty passage and an empty candidate are identical, and are refused', () => {
    expect(evaluateUnchangedProposal('', '').isUnchanged).toBe(true);
  });

  it('a deletion to nothing is a change, and is not refused here', () => {
    expect(evaluateUnchangedProposal(PASSAGE, '')).toEqual({ isUnchanged: false });
  });
});

describe('unchanged-proposal law · the runtime seam', () => {
  const turn = read('lib/manuscript/editorialRuntime/turn.ts');

  it('is measured against the frozen locus, inside the proposal branch, before the no-op law and before persistence', () => {
    const proposalGate = turn.indexOf("if (admission.outcome.kind === 'reply_with_proposal')");
    const unchangedGate = turn.indexOf('const unchanged = assembly.locusPresentNow === false');
    const noopGate = turn.indexOf('const noop = await detectNoopAdjustment({');
    const persistence = turn.indexOf('const persisted = await persistMaiaEditorialOutcome({');
    expect(proposalGate).toBeGreaterThan(-1);
    expect(unchangedGate).toBeGreaterThan(proposalGate);
    expect(noopGate).toBeGreaterThan(unchangedGate);
    expect(persistence).toBeGreaterThan(noopGate);
    expect(turn).toMatch(/evaluateUnchangedProposal\(\s*invocation\.locusText, admission\.outcome\.proposal\.replacementText\)/);
    /* Behaviour, including the restoration exception, is proved on the real function in unchangedProposalRuntime.test.ts. */
  });

  it('refuses the whole turn: the refusal is returned, never downgraded to a reply', () => {
    expect(turn).toContain('if (unchanged.isUnchanged) return { ok: false, reason: unchanged.reason, detail: unchanged.detail };');
  });

  it('the route answers it as a held line (409 family), not a provider fault', () => {
    const route = read('app/api/writers-studio/editorial/turn/route.ts');
    const scopeRefused = route.slice(route.indexOf('const scopeRefused ='), route.indexOf('const disclosureRefused ='));
    expect(scopeRefused).toContain("turn.reason === 'unchanged_editorial_proposal'");
  });

  it('the client turns it into a refusal in the writer’s terms, never a raw code', () => {
    const client = read('lib/writersStudio/rebuild/editorialCollaboration.ts');
    const at = client.indexOf("body?.error === 'unchanged_editorial_proposal'");
    expect(at).toBeGreaterThan(-1);
    expect(client.slice(at, at + 400)).toContain("reason: 'turn_refused'");
  });
});
