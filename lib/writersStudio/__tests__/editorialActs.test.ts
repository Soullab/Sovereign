/**
 * The editorial instrument (founder "build it", 2026-12-15): MAIA's typed acts, resolved only against the writer's own words;
 * one focus owner; "Use that" applies her exact wording with no model call; a scroll never re-holds a stale selection.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { actsOf, editorialActTools, leadingAct, readStudioReply, resolveActs, resolveWords } from '../editorialActs';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const CHAPTER = [
  '“Hope is the thing with feathers that perches in the soul and never stops singing.” — Emily Dickinson',
  'Every evening the keeper climbed the hundred and nine steps, counting them aloud.',
  'The lantern burned. The lantern burned.',
  '“Who looks outside, dreams; who looks inside, awakes.” — C. G. Jung',
].join('\n\n');

describe('resolving her words against the chapter', () => {
  it('returns the writer’s exact words, whatever quote, dash, case or spacing style she used', () => {
    expect(resolveWords(CHAPTER, '"hope is the thing with feathers that perches in the soul and never stops singing." - Emily Dickinson'))
      .toBe('“Hope is the thing with feathers that perches in the soul and never stops singing.” — Emily Dickinson');
    expect(resolveWords(CHAPTER, 'Every evening the keeper   climbed')).toBe('Every evening the keeper climbed');
  });
  it('refuses absent and ambiguous words instead of guessing', () => {
    expect(resolveWords(CHAPTER, 'The soul should always stand ajar')).toBeNull();
    expect(resolveWords(CHAPTER, 'The lantern burned.')).toBeNull();
    expect(resolveWords(CHAPTER, 'abc')).toBeNull();
  });
  it('keeps only resolvable, well-formed acts; drops unknown tools and no-op offers', () => {
    const acts = resolveActs([
      { name: 'take_writer_to_passage', input: { words: 'Who looks outside, dreams' } },
      { name: 'offer_wording', input: { original: 'never stops singing', replacement: 'never stops at all' } },
      { name: 'offer_wording', input: { original: 'nowhere in the text', replacement: 'x' } },
      { name: 'offer_wording', input: { original: 'counting them aloud', replacement: 'counting them aloud' } },
      { name: 'apply_edit', input: { words: 'Every evening' } },
    ], 'S1', CHAPTER);
    expect(acts).toEqual([
      { kind: 'focus', sectionId: 'S1', exact: 'Who looks outside, dreams' },
      { kind: 'offer', sectionId: 'S1', exact: 'never stops singing', replacement: 'never stops at all' },
    ]);
    expect(leadingAct(acts)?.kind).toBe('offer');
    expect(resolveActs([{ name: 'take_writer_to_passage', input: { words: 'Every evening' } }], null, CHAPTER)).toEqual([]);
  });
  it('reads stored acts back defensively', () => {
    expect(actsOf({ acts: [{ kind: 'focus', sectionId: 'S', exact: 'x' }, { kind: 'bogus' }] })).toEqual([{ kind: 'focus', sectionId: 'S', exact: 'x' }]);
    expect(actsOf(null)).toEqual([]);
  });
  it('one structured reply: her words, plus focus, plus (only where allowed) offered wording; no manuscript text in the schema', () => {
    const [withOffer] = editorialActTools(true); const [focusOnly] = editorialActTools(false);
    expect(withOffer.name).toBe('studio_reply');
    expect(Object.keys((withOffer.inputSchema as { properties: object }).properties)).toEqual(['reply', 'take_to_passage', 'offer_wording']);
    expect(Object.keys((focusOnly.inputSchema as { properties: object }).properties)).toEqual(['reply', 'take_to_passage']);
    expect(withOffer.schemaEnforcement).toBe('required');
    expect(JSON.stringify(withOffer)).not.toMatch(/Dickinson|keeper/);
    expect(readStudioReply({ reply: ' Here. ', take_to_passage: 'Every evening', offer_wording: { original: 'a', replacement: 'b' } }))
      .toEqual({ reply: 'Here.', acts: [{ name: 'take_writer_to_passage', input: { words: 'Every evening' } }, { name: 'offer_wording', input: { original: 'a', replacement: 'b' } }] });
    expect(readStudioReply({ take_to_passage: 'x' })).toBeNull();
  });
});

describe('wiring', () => {
  it('askMaia sends the acts in Refine, any chapter, never in Sanctuary; wording only outside Develop and Review; route resolves against every supplied section', () => {
    const ask = read('lib/manuscript/ask/askReader.ts');
    expect(ask).toMatch(/const actsAllowed = ctx\.kind === 'work' && ctx\.refine === true && ctx\.sanctuary !== true;/);
    expect(ask).toMatch(/const offerAllowed = actsAllowed && ctx\.kind === 'work' && ctx\.room !== 'develop' && ctx\.room !== 'review'\s*&& examplesAllowed/);
    expect(ask).toMatch(/toolChoice: \{ type: 'tool' as const, name: STUDIO_REPLY_TOOL_NAME \}/);
    const route = read('app/api/sovereign/manuscripts/[id]/ask/route.ts');
    expect(route).toMatch(/resolveActs\(outcome\.acts \?\? \[\], built\.facts\.locus\?\.sectionId \?\? null, built\.facts\.locus\?\.body \?\? null,\s*standingRead\?\.sections/);
    expect(route.indexOf('resolveActs(')).toBeGreaterThan(route.indexOf('if (!storing)'));
  });
  it('a passage resolves in another supplied section, never ambiguously; wording only where the writer is', () => {
    const raw = [{ name: 'take_writer_to_passage', input: { words: 'the tide came in' } }];
    expect(resolveActs(raw, 'here', 'Nothing about water.', [{ id: 'ch5', body: 'At last the tide came in slowly.' }]))
      .toEqual([{ kind: 'focus', sectionId: 'ch5', exact: 'the tide came in' }]);
    expect(resolveActs(raw, 'here', 'x', [{ id: 'a', body: 'the tide came in' }, { id: 'b', body: 'and the tide came in' }])).toEqual([]);
    const offer = [{ name: 'offer_wording', input: { original: 'the tide came in', replacement: 'the sea returned' } }];
    expect(resolveActs(offer, 'here', 'Nothing about water.', [{ id: 'ch5', body: 'the tide came in' }])).toEqual([]);
  });
  it('the browser client forwards refine to the server (it was dropped before)', () => {
    expect(read('lib/writersStudio/askClient.ts')).toMatch(/\.\.\.\(input\.refine \? \{ refine: true \} : \{\}\)/);
  });
  it('the conversation follows the act and routes "Use that" to the offer before the old example path', () => {
    const w = read('app/writers-studio/canvas/WorkConversation.tsx');
    expect(w).toMatch(/const act = leadingAct\(t\.acts \?\? \[\]\);\s*if \(act\) onEditorialAct\(act\);/);
    expect(w.indexOf('onUseAgreed()')).toBeLessThan(w.indexOf('onTryExampleOnPage({ askThreadId: thread.id, turnIndex: exampleTurn.index })'));
    expect(w).not.toMatch(/parseWalkAt|findPassageInReply/);
  });
  it('"Use that" saves her exact wording and applies it through the existing path, with no model call', () => {
    const c = read('app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx');
    const use = c.slice(c.indexOf('const useAgreedWording'), c.indexOf('const agreedApplication'));
    expect(use).toMatch(/saveWorkingRevision\(\{/);
    expect(use).toMatch(/text: offer\.replacement/);
    expect(use).toMatch(/applyVersionById\(suggestedVersionId\)/);
    expect(use).not.toMatch(/sendEditorial|editorial\/turn|runPassageAct/);
    const follow = c.slice(c.indexOf('const followMaiaAct'), c.indexOf('const pendingAgreedApply'));
    expect(follow).toMatch(/holdPassage\(section, found\.start, found\.end, found\.text\)/);
    expect(follow).not.toMatch(/openWorkspace|setDeskForPassage/);
  });
  it('a scroll never re-holds a stale selection; MAIA’s act clears the hand flag', () => {
    const v = read('app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx');
    expect(v).toMatch(/!talkingAboutPassage\.current && !byScroll\) props\.onHoldPassage/);
    expect(v).toMatch(/selectedByHand\.current = false;\s*props\.onMaiaAct\?\.\(act\)/);
  });
  it('the light is announced and not colour alone; motion respects reduced-motion', () => {
    const l = read('app/dev/writers-studio-pc3-live/PassageLight.tsx');
    expect(l).toMatch(/aria-live="polite"/);
    const css = read('app/writers-studio/full-redesign/notebook.css');
    expect(css).toMatch(/\.ws-light\{[^}]*inset 2px 0 0/);
    expect(css).toMatch(/prefers-reduced-motion:reduce\)\{\.ws-light,\.ws-offer\{animation:none\}/);
  });
});

describe('exact placement', () => {
  it('places wording containing $ sequences exactly as written', () => {
    const { applyExactlyOnce } = require('../../manuscript/exactText');
    const r = applyExactlyOnce('It cost a price.', 'a price', 'exactly $& and $$5');
    expect(r).toEqual({ ok: true, applied: 'It cost exactly $& and $$5.' });
  });
});

/* Founder ruling 2026-12-15 ("Yes, with my yes"): a detected quotation changes only with the writer's own separate yes. */
describe('quotation change needs the writer’s explicit yes', () => {
  const readSrc = (p: string) => require('fs').readFileSync(require('path').join(process.cwd(), p), 'utf8') as string;
  it('the server refusal still stands unless the yes is exactly true', () => {
    const adoption = readSrc('lib/manuscript/editorialRuntime/adoption.ts');
    expect(adoption).toMatch(/if \(wording !== null && input\.quotationChangeConfirmed !== true\s*&& altersProtectedText\(/);
    const route = readSrc('app/api/writers-studio/editorial/adoption/route.ts');
    expect(route).toMatch(/typeof b\.quotationChangeConfirmed !== 'boolean'/);
    expect(route).toMatch(/b\.quotationChangeConfirmed === true \? \{ quotationChangeConfirmed: true \} : \{\}/);
  });
  it('"Use that" never sends the yes; only the separate quotation button does', () => {
    const c = readSrc('app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx');
    expect(c).toMatch(/void applyVersionById\(suggestedVersionId\)\.then/);
    expect(c).toMatch(/await applyVersionById\(versionId, true\);/);
    expect((c.match(/applyVersionById\([^)]*, true\)/g) ?? []).length).toBe(1);
    expect(readSrc('app/dev/writers-studio-pc3-live/PassageLight.tsx')).toMatch(/data-offer-quote-yes onClick=\{onConfirmQuotation\}>Yes, change the quotation/);
  });
});

/* D-LL1 (Lantern Ledger run 1, 2026-12-15): MAIA said her rewrite was beside the writer's words; it had been dropped for length. */
describe('wording declared for the page that was not placed', () => {
  const { offerNotPlaced, offerNotPlacedOf, resolveActs, EDITORIAL_ACTS_INSTRUCTION } = require('../editorialActs');
  const body = 'Iven closed the book. The snow kept falling over Ostwick.';
  const offer = (original: string, replacement: string) => ({ name: 'offer_wording', input: { original, replacement } });

  it('places a scene-length rewrite that the old 1,200-character limit dropped (founder ruling 2026-12-15)', () => {
    const raw = [offer('Iven closed the book.', 'The page he had thought blank was not blank. '.repeat(60))];
    const acts = resolveActs(raw, 's1', body);
    expect(acts.filter((a: { kind: string }) => a.kind === 'offer')).toHaveLength(1);
    expect(offerNotPlaced(raw, acts, true)).toBeNull();
  });
  it('is marked too_long when the replacement exceeds a scene, and nothing is placed', () => {
    const raw = [offer('Iven closed the book.', 'x'.repeat(8001))];
    const acts = resolveActs(raw, 's1', body);
    expect(acts.some((a: { kind: string }) => a.kind === 'offer')).toBe(false);
    expect(offerNotPlaced(raw, acts, true)).toBe('too_long');
  });
  it('is marked not_found when the original is not the writer\'s words', () => {
    const raw = [offer('Iven opened the book.', 'Iven shut it.')];
    expect(offerNotPlaced(raw, resolveActs(raw, 's1', body), true)).toBe('not_found');
  });
  it('is marked not_here when the writer is not at a passage', () => {
    const raw = [offer('Iven closed the book.', 'Iven shut it.')];
    expect(offerNotPlaced(raw, resolveActs(raw, null, null), false)).toBe('not_here');
  });
  it('is not marked when the wording was placed, or when none was declared', () => {
    const raw = [offer('Iven closed the book.', 'Iven shut the book.')];
    expect(offerNotPlaced(raw, resolveActs(raw, 's1', body), true)).toBeNull();
    expect(offerNotPlaced([{ name: 'take_writer_to_passage', input: { words: 'Iven closed the book.' } }], [], true)).toBeNull();
  });
  it('reads back only a known mark from provenance', () => {
    expect(offerNotPlacedOf({ offerNotPlaced: 'too_long' })).toBe('too_long');
    expect(offerNotPlacedOf({ offerNotPlaced: 'something else' })).toBeNull();
    expect(offerNotPlacedOf(null)).toBeNull();
  });
  it('tells MAIA the size of a proposal and never to claim a long rewrite is on the page', () => {
    expect(EDITORIAL_ACTS_INSTRUCTION).toMatch(/at most 8,000 characters/);
    expect(EDITORIAL_ACTS_INSTRUCTION).toMatch(/never say it is beside their words or on their page/);
  });
});
