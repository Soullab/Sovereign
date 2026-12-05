/** Standing rules for the design record (Team Library WU-2, #2422). Synthetic documents only. */
import { describe, expect, it } from '@jest/globals';

import type { AuthorityState } from '../authority';
import { applyAuthority, classifyDocument, classifyLogPassage, namedCodePaths, statusLine, unhedgedRuling, type Standing } from '../standing';

const EXISTS = new Set(['lib/a/one.ts', 'lib/a/two.ts', 'app/api/x/route.ts', 'scripts/deploy.sh']);
const exists = (p: string) => EXISTS.has(p);
const doc = (path: string, status: string | null, body = '') =>
  classifyDocument({ path, text: `# Title\n\n${status === null ? '' : `**Status:** ${status}\n`}\n${body}`, pathExists: exists });

describe('ruled: only an unhedged ruling of the document itself', () => {
  it.each([
    ['RATIFIED by the founder, 2026-08-01.'],
    ['RULED — Option A approved.'],
    ['founder-ratified'],
    ['FOUNDER PRODUCT / ARCHITECTURE RULING'],
    ['RATIFIED by the founder (2026-07-17) — doc-only; no implementation changes authorized'],
    ['Canon (ratified 2026-07-26).'],
  ])('"%s" → ruled, citing the status line', (status) => {
    const r = doc('docs/governance/X.md', status);
    expect(r.standing).toBe('ruled');
    expect(r.reasons[0]).toContain('status line');
  });

  it.each([
    ['CANDIDATE, pending founder ratification'],
    ['OPEN — awaiting founder ruling'],
    ['Design conversation OPENED through the ruled authorization'],
    ['2026-08-05, authored under the ratified floor plan'],
    ['Not ratified'],
    ['draft for ruling'],
    ['Needs founder ruling'],
    ['Submitted for ruling'],
    ['Option B ruled out'],
    ['Ruling withdrawn'],
    ['Ruling-ready'],
  ])('"%s" → never ruled (weaker when unclear)', (status) => {
    expect(doc('docs/governance/X.md', status).standing).not.toBe('ruled');
  });

  it('does not treat a bare "Canon" status as a ruling: the brief asks for a ratification marker', () => {
    expect(doc('docs/canon/X.md', 'Canon')).toEqual({ standing: 'unclassified', reasons: ['status line: "Canon" (canon folder, but no ratification marker)'] });
  });
});

describe('rule order: superseded, then held, then ruled', () => {
  it('superseded outranks a ruling only when the status leads with it or names a successor', () => {
    expect(doc('docs/canon/X.md', 'Superseded — was RATIFIED 2026-01-01').standing).toBe('superseded');
    expect(doc('docs/canon/X.md', 'RATIFIED 2026-01-01, superseded by Y').standing).toBe('superseded');
    expect(doc('docs/canon/X.md', 'RATIFIED, replaces the retired X').standing).toBe('ruled');
  });

  it('reads a hold or a supersession marked in the header, not only the status line', () => {
    expect(doc('docs/design/X.md', null, '> ⛔ HOLD: waiting on consent design\n\nlib/a/one.ts lib/a/two.ts').standing).toBe('held');
    expect(doc('docs/design/X.md', null, '## SUPERSEDED\n\nSee the new room.').standing).toBe('superseded');
    expect(doc('docs/design/X.md', null, 'This plan was superseded by ROOM_V2.').standing).toBe('superseded');
  });

  it('does not treat a lifted hold as a hold', () => {
    expect(doc('docs/governance/X.md', 'HOLD lifted 2026-11-01; RULED').standing).toBe('ruled');
    expect(doc('docs/design/X.md', null, '> HOLD lifted by the founder').standing).toBe('designed');
  });

  it('puts held ahead of ruled, and a filename assessment ahead of code', () => {
    expect(doc('docs/canon/X.md', 'RULED, then put ON HOLD').standing).toBe('held');
    expect(classifyDocument({ path: 'docs/design/ROOM_AUDIT_2026.md', text: 'Checked lib/a/one.ts and lib/a/two.ts.', pathExists: exists }))
      .toEqual({ standing: 'considered', reasons: ['filename marks it as an assessment or proposal (ROOM_AUDIT_2026.md)'] });
  });
});

describe('code exists: enough named code, found at the pinned version', () => {
  it('needs at least two existing paths and at least half of those named', () => {
    expect(doc('docs/design/X.md', null, 'See `lib/a/one.ts` and lib/a/two.ts and lib/a/missing.ts').standing).toBe('code_exists');
    expect(doc('docs/design/X.md', null, 'Only `lib/a/one.ts`.').standing).toBe('unclassified');
    expect(doc('docs/design/X.md', null, 'lib/a/one.ts lib/a/two.ts lib/n/1.ts lib/n/2.ts lib/n/3.ts').standing).toBe('unclassified');
  });

  it('never says "live" and explains itself', () => {
    const r = doc('docs/design/X.md', null, 'lib/a/one.ts and app/api/x/route.ts');
    expect(r.reasons[0]).toMatch(/^2 of 2 named code paths exist at this version/);
    expect(JSON.stringify(r)).not.toMatch(/\blive\b|implemented|shipped|deployed/i);
  });

  it('does not take a success claim as evidence: a "breakthrough" with no code is not code_exists', () => {
    const body = 'We shipped lib/new/engine.ts and app/new/page.tsx.';
    const inDesign = doc('docs/design/BREAKTHROUGH.md', 'COMPLETE — fully implemented and live', body);
    expect(inDesign.standing).toBe('designed');
    expect(inDesign.reasons[0]).toContain('none of 2 named code paths exist');
    expect(doc('docs/architecture/BREAKTHROUGH.md', 'COMPLETE — fully implemented and live', body).standing).toBe('unclassified');
  });
});

describe('designed, considered, unclassified', () => {
  it('labels a design or spec with no matching code as designed, but not an architecture note', () => {
    expect(doc('docs/specs/X.md', null, 'A plan.').standing).toBe('designed');
    expect(doc('docs/architecture/X.md', null, 'A plan.').standing).toBe('unclassified');
  });
  it('labels drafts and assessments as considered', () => {
    expect(doc('docs/governance/X.md', 'PRODUCT-RESEARCH DRAFT').standing).toBe('considered');
    expect(classifyDocument({ path: 'docs/governance/PRICING_OPTIONS.md', text: 'no status', pathExists: exists }).standing).toBe('considered');
  });
  it('falls back to unclassified, saying no rule matched', () => {
    expect(doc('docs/standards/X.md', null, 'Some guidance.')).toEqual({ standing: 'unclassified', reasons: ['no status line, and no rule matched'] });
  });
});

describe('what counts as a status line and a code path', () => {
  it('reads key-value and front-matter status, not table rows or later lines', () => {
    expect(statusLine('---\nstatus: founder-ratified\n---')).toBe('founder-ratified');
    expect(statusLine('| Status | Component |\n|---|---|')).toBeNull();
    expect(statusLine(`${'\n'.repeat(45)}Status: RATIFIED`)).toBeNull();
  });
  it('finds named code paths without escapes, globs or URL tails', () => {
    expect(namedCodePaths('lib/a/one.ts, ./app/api/x/route.ts:12, lib/**/*.ts, ../lib/b.ts, https://x.dev/lib/c.ts')).toEqual(['lib/a/one.ts', 'app/api/x/route.ts']);
  });
  it('finds the first unhedged ruling term only', () => {
    expect(unhedgedRuling('awaiting founder ruling. Later, on the 9th, the founder RULED it.')).toBe('RULED');
    expect(unhedgedRuling('pending ratification')).toBeNull();
  });
});

describe('founder authority overrides the derived standing, and says so', () => {
  const derived = { standing: 'designed' as const, reasons: ['design folder; names no code paths'] };
  const cases: Array<[AuthorityState, Standing]> = [
    ['current', 'ruled'], ['foundational', 'ruled'], ['superseded', 'superseded'], ['historical', 'superseded'], ['exploratory', 'considered'],
  ];
  it.each(cases)('%s → %s', (authority, standing) => {
    const r = applyAuthority(derived, authority);
    expect(r.standing).toBe(standing);
    expect(r.reasons[0]).toBe(`founder set authority: ${authority}`);
    expect(r.reasons[1]).toBe('derived: design folder; names no code paths');
  });
  it('leaves the default working state alone', () => {
    expect(applyAuthority(derived, 'working')).toBe(derived);
    expect(applyAuthority(derived, null)).toBe(derived);
  });
});

describe('priority log passages, entry by entry', () => {
  it('cites the entry heading for a ruling and for a hold in the same passage', () => {
    const passage = '## 2026-12-05 Witness only\nFounder ruling: Witness and Companion only.\n\n## 2026-12-04 Room lane\nThe room lane stays on HOLD.';
    const out = classifyLogPassage(passage);
    expect(out.map((r) => r.standing).sort()).toEqual(['held', 'ruled']);
    expect(out.find((r) => r.standing === 'ruled')!.reasons[0]).toContain('entry "2026-12-05 Witness only"');
    expect(out.find((r) => r.standing === 'held')!.reasons[0]).toContain('entry "2026-12-04 Room lane"');
  });

  it.each([
    ['Awaiting founder ruling on the room.'],
    ['Not ratified yet.'],
    ['Option B was ruled out.'],
    ['The hold was lifted: HOLD lifted 2026-11-01.'],
    ['Opened the lane; work continues.'],
  ])('"%s" → considered, never ruled or held', (passage) => {
    expect(classifyLogPassage(passage)).toEqual([{ standing: 'considered', reasons: ['priority log passage with no unhedged ruling or hold'] }]);
  });

  it('says when the heading falls before the passage', () => {
    expect(classifyLogPassage('…continues. RULED: proceed.')[0].reasons[0]).toContain('an entry whose heading falls before this passage');
  });
});
