/* Founder 2026-12-15 ("Start with caching"): the instructions that are the same on every turn sit before the Work header,
   so workCacheBreaks caches them; what changes between turns comes after it. */
import fs from 'fs';
import path from 'path';

const src = fs.readFileSync(path.join(process.cwd(), 'lib/manuscript/ask/askReader.ts'), 'utf8');
const work = src.slice(src.indexOf("? [WORK_STANDING,"), src.indexOf("...(opts.correction ? ['', opts.correction] : [])].join"));
const header = work.indexOf("'--- THE WORK YOU ARE SPEAKING WITH ---'");

describe('the Work prompt puts what never changes inside the cached prefix', () => {
  it('the Studio guide, the action offers and Refine come before the Work header', () => {
    for (const k of ['studioGuideInstruction(', 'studioActionsInstruction(', 'REFINE_INSTRUCTION']) {
      expect(work.indexOf(k)).toBeGreaterThan(0);
      expect(work.indexOf(k)).toBeLessThan(header);
    }
  });
  it('what changes between turns comes after it, and the Work’s own rules stay last', () => {
    for (const k of ['workIntegrityRules(', 'HISTORY_GROUNDING', 'roomInstruction(', 'explanationInstruction(', 'teachingTurnInstruction(', 'beginningTurnInstruction(']) {
      expect(work.indexOf(k)).toBeGreaterThan(header);
    }
    expect(work.indexOf('programInstructions')).toBeGreaterThan(work.indexOf('beginningTurnInstruction('));
  });
});
