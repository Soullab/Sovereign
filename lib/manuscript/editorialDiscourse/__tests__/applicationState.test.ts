/**
 * Continuity (#1800, E0 walk 2026-11-23): MAIA must be able to tell what she
 * proposed, what the writer applied, what the writer undid, and what the page says now.
 * Before this, every proposal was shown to her identically, and after Use it → Undo
 * she described the undone cut as the manuscript.
 */
import { editorialCandidates, type VersionRecord } from '../contract';

const ORIGINAL = 'The island was simply changed by the storm. I wrote this because it was the explanation I could bear to give.';
const CUT = 'The island was simply changed by the storm.';

function render(version: Partial<VersionRecord>, presentNow?: boolean): string {
  const v: VersionRecord = { kind: 'version', id: 'v1', author: 'maia', wording: CUT, supersedes: null, ...version } as VersionRecord;
  const out = editorialCandidates({
    locus: { chainId: 'c1', originalText: ORIGINAL, ...(presentNow === undefined ? {} : { presentNow }) },
    surround: null, turns: [], versions: [v], insights: [], directions: [], bindings: [],
    declaredAct: 'discourse',
  });
  if (!out.ok) throw new Error(out.reason);
  return out.blocks.map((b) => b.text).join('\n');
}

describe('what the writer did with a proposal reaches MAIA', () => {
  test('a proposal with no apply receipt is said to have no record, never asserted about the page', () => {
    const text = render({});
    expect(text).toContain('only proposed: the Studio holds no record of the writer applying it');
    expect(text).not.toContain('never applied to the manuscript');
    expect(text).not.toContain('APPLIED by the writer');
  });

  test('an applied proposal is history, not a claim about the page now', () => {
    const text = render({ application: 'applied' });
    expect(text).toContain('APPLIED by the writer: the manuscript took this wording then (later edits may have changed it)');
  });

  test('an applied-then-undone proposal is said NOT to be in the manuscript', () => {
    const text = render({ application: 'undone' });
    expect(text).toContain('the writer applied this, then UNDID it: the manuscript does not hold it');
    expect(text).not.toContain('APPLIED by the writer: the manuscript took');
  });
});

describe('authorship is not ownership', () => {
  function chain(memberWording: string): string {
    const out = editorialCandidates({
      locus: { chainId: 'c1', originalText: ORIGINAL, presentNow: true },
      surround: null, turns: [], insights: [], directions: [], bindings: [], declaredAct: 'discourse',
      versions: [
        { kind: 'version', id: 'maia-1', author: 'maia', wording: CUT, supersedes: null },
        { kind: 'version', id: 'writer-2', author: 'member', wording: memberWording, supersedes: 'maia-1', application: 'undone' },
      ],
    });
    if (!out.ok) throw new Error(out.reason);
    return out.blocks.map((b) => b.text).join('\n');
  }

  test('wording the writer used unchanged stays MAIA\'s, and her line points to what happened', () => {
    const text = chain(CUT);
    expect(text).toContain("MAIA's suggested wording (from maia-1), which the writer chose to use unchanged");
    expect(text).toContain('carried forward unchanged as their version writer-2');
    expect(text).toContain('the writer applied this, then UNDID it');
    // Her line no longer claims a bare "never applied" for wording that was applied as the writer's version.
    const maiaLine = text.split('\n').find((l) => l.includes('maia-1,') || l.includes('wording maia-1'))!;
    expect(maiaLine).not.toContain('only proposed: never applied');
  });

  test('wording the writer changed is theirs: no claim that it was MAIA\'s', () => {
    const text = chain(CUT + ' Then the tide came in.');
    expect(text).not.toContain("MAIA's suggested wording");
    expect(text).not.toContain('carried forward unchanged');
  });
});

describe('whether the page still reads the passage reaches MAIA', () => {
  test('present now', () => {
    expect(render({}, true)).toContain('The manuscript reads exactly this wording now.');
  });
  test('changed since', () => {
    const text = render({ application: 'applied' }, false);
    expect(text).toContain('The manuscript NO LONGER reads exactly this wording');
    expect(text).toContain('Do not describe it, or any proposal, as what the page says now.');
  });
  test('unknown is never said as a yes or a no', () => {
    const text = render({});
    expect(text).not.toContain('reads exactly this wording now');
    expect(text).not.toContain('NO LONGER reads');
  });
});

/* Founder direction 2026-12-02: the conversation continues across "Use it". When the page was CHECKED and reads one of
   this chain's own applied versions, MAIA is told which wording the writer had and which they have. */
describe('after the writer takes a version, MAIA is told what the page reads now', () => {
  function renderLocus(locus: { presentNow?: boolean; standingVersionId?: string }, application?: 'applied' | 'undone'): string {
    const v = { kind: 'version', id: 'v1', author: 'maia', wording: CUT, supersedes: null, ...(application ? { application } : {}) } as VersionRecord;
    const out = editorialCandidates({
      locus: { chainId: 'c1', originalText: ORIGINAL, ...locus },
      surround: null, turns: [], versions: [v], insights: [], directions: [], bindings: [],
      declaredAct: 'discourse',
    });
    if (!out.ok) throw new Error(out.reason);
    return out.blocks.map((b) => b.text).join('\n');
  }

  test('a standing applied version is named as the passage as it stands, and the original as what they had', () => {
    const text = renderLocus({ presentNow: false, standingVersionId: 'v1' }, 'applied');
    expect(text).toContain('because the writer put version v1 on the page: it now reads version v1 below, exactly');
    /* Not called "your wording": the version on the page may be the writer's own. */
    expect(text).not.toContain('your wording onto the page');
    expect(text).toContain('the wording here is what they HAD; version v1 is what they HAVE');
    expect(text).toContain('they mean what the page reads now');
    /* Her own Apply is not described as an unexplained change by the writer. */
    expect(text).not.toContain('the writer has changed it since');
    /* Founder ruling 2026-12-02: the next proposal replaces what stands on the page, and MAIA is told exactly that. */
    expect(text).toContain("A PROPOSAL OF YOURS NOW REPLACES VERSION v1'S WORDING, WHICH IS WHAT THE PAGE READS");
    expect(text).not.toContain('THIS IS THE ONLY TEXT ANY PROPOSAL OF YOURS REPLACES');
  });

  test('NEGATIVE: the page moved on but nothing was established: the old, cautious line and no claim about what it reads', () => {
    const text = renderLocus({ presentNow: false }, 'applied');
    expect(text).toContain('The manuscript NO LONGER reads exactly this wording: the writer has changed it since.');
    expect(text).not.toContain('it now reads version');
  });

  test('NEGATIVE: a standing version is never said while the page still reads the original, or when presence is unknown', () => {
    expect(renderLocus({ presentNow: true, standingVersionId: 'v1' }, 'applied')).not.toContain('it now reads version');
    /* ...and in each of those cases the original proposal law is said, unchanged. */
    for (const locus of [{ presentNow: true, standingVersionId: 'v1' }, { standingVersionId: 'v1' }, { presentNow: false }]) {
      expect(renderLocus(locus, 'applied')).toContain('THIS IS THE ONLY TEXT ANY PROPOSAL OF YOURS REPLACES');
      expect(renderLocus(locus, 'applied')).not.toContain('A PROPOSAL OF YOURS NOW REPLACES');
    }
    expect(renderLocus({ standingVersionId: 'v1' }, 'applied')).not.toContain('it now reads version');
  });
});
