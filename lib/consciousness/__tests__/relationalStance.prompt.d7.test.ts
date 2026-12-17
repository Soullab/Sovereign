/**
 * D7 — the single relational stance actually reaches what MAIA is told.
 *
 * Independent review 2026-12-14 found relationshipModeAddendum was set by /api/between/chat
 * but no MaiaContext builder carried it, so it never reached a prompt. D7 now has maiaService
 * add the (input-free) stance itself on every prompt path the member route uses:
 *   FAST   — the template string (relationalStanceBlock)
 *   CORE   — MaiaContext.relationshipModeAddendum → buildMaiaWisePrompt → appendAllContextAddenda
 *   CORE repair — spreads the CORE context
 *   DEEP   — the consultation's context addenda (the only prompt seam on DEEP-primary)
 *   DEEP repair — MaiaContext.relationshipModeAddendum → buildMaiaComprehensivePrompt
 * Sanctuary turns get none of it (no new text in Sanctuary).
 *
 * The behaviour tests below build real prompts through maiaVoice. FAST and DEEP-primary are
 * assembled inline in maiaService (template string / addenda join) and are pinned in
 * comment-stripped source instead. MAIA_SAFE_MODE=true uses buildSimpleMaiaPrompt, which
 * carries no addenda at all; that is pre-existing and not changed here.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

import { buildRelationalStanceAddendum } from '../relationshipPolicy';
import { buildMaiaWisePrompt, buildMaiaComprehensivePrompt } from '@/lib/sovereign/maiaVoice';

const STANCE = buildRelationalStanceAddendum();
const HEADER = 'RELATIONAL STANCE (the same for every person, from the first meeting)';

const code = (t: string) =>
  t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '').replace(/([;{}),])[ \t]*\/\/.*$/gm, '$1');
const SVC = code(readFileSync(join(__dirname, '../../..', 'lib/sovereign/maiaService.ts'), 'utf8'));

describe('D7 · the stance is in the assembled prompt (behaviour, real prompt builders)', () => {
  const base = { sessionId: 's-d7', summary: '' } as any;

  it('CORE: buildMaiaWisePrompt carries the full stance when the context holds it', () => {
    const prompt = buildMaiaWisePrompt({ ...base, relationshipModeAddendum: STANCE }, 'hello', []);
    expect(prompt).toContain(HEADER);
    expect(prompt).toContain('SHARED HISTORY (claim only what is true)');
  });

  it('CORE: without the field, the stance is absent (the assertion above is not vacuous)', () => {
    expect(buildMaiaWisePrompt(base, 'hello', [])).not.toContain(HEADER);
  });

  it('DEEP repair: buildMaiaComprehensivePrompt carries the stance', () => {
    const { prompt } = buildMaiaComprehensivePrompt('hello', { ...base, relationshipModeAddendum: STANCE }, []);
    expect(prompt).toContain(HEADER);
    expect(buildMaiaComprehensivePrompt('hello', base, []).prompt).not.toContain(HEADER);
  });
});

describe('D7 · maiaService puts the stance on every path, never in Sanctuary (source pins)', () => {
  it('FAST template includes the stance block, gated on Sanctuary', () => {
    expect(SVC).toMatch(/const relationalStanceBlock = isSanctuary \? '' : `\\n\\n\$\{buildRelationalStanceAddendum\(\)\}`;/);
    expect(SVC).toMatch(/\$\{relationalStanceBlock\}\$\{relationshipContext\}/);
  });

  it('CORE context sets it (CORE repair spreads the same context)', () => {
    expect(SVC).toMatch(/const context: MaiaContext = \{\s*sessionId,\s*relationshipModeAddendum: isSanctuary \? undefined : buildRelationalStanceAddendum\(\),/);
    expect(SVC).toMatch(/const repairedContext = \{ \.\.\.context \};/);
  });

  it('DEEP consultation addenda lead with it, and DEEP repair context sets it', () => {
    expect(SVC).toMatch(/const consultationContextAddenda = \[\s*isSanctuaryDeep \? undefined : buildRelationalStanceAddendum\(\),/);
    expect(SVC).toMatch(/const repairedContext: MaiaContext = \{\s*sessionId,\s*relationshipModeAddendum: isSanctuaryDeep \? undefined : buildRelationalStanceAddendum\(\),/);
  });

  it('the stance is built from the input-free builder only (no member data passed)', () => {
    expect(SVC.match(/buildRelationalStanceAddendum\(([^)]*)\)/g)!.every(c => c === 'buildRelationalStanceAddendum()')).toBe(true);
  });
});
