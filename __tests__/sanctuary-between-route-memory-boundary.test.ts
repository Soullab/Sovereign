/**
 * Sanctuary is a read AND write boundary on the text (between) route.
 *
 * Canon: "Sanctuary sessions never read or write memory" (docs/canon/MAIA_MEMORY_ROADMAP.md,
 * architectural invariants) and Sanctuary invariant 6 (absolute boundary). F10 pinned the same
 * boundary on the voice route; maiaService already skips relationship memory in Sanctuary on
 * every path. This pins the between route, where several loads and writes were governed only by
 * an anonymous-user check.
 *
 * Method (as F10): the route handler cannot be invoked without its full runtime, so each
 * memory call site is located in the real source, with comments stripped, and its enclosing
 * block guards are read. A call is governed when an enclosing guard excludes Sanctuary.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const ROUTE = join(__dirname, '..', 'app/api/between/chat/route.ts');

/** Strip line and block comments so no pin can be satisfied by prose. */
export function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '').replace(/([;{}),])[ \t]*\/\/.*$/gm, '$1');
}

const EXCLUDES_SANCTUARY = /!\s*isSanctuary\b/;
const NEGATED_ELSE_OF = /^if\s*\(\s*isSanctuary\s*\)$/;

/**
 * Headers of the blocks enclosing `idx`, innermost last. A header is the text between the
 * previous `;`, `{` or `}` and the block's `{`. An `else` block whose `if` was `if (isSanctuary)`
 * is reported as `!isSanctuary`.
 */
export function enclosingGuards(src: string, idx: number): string[] {
  const stack: string[] = [];
  let lastClosedHeader = '';
  let segStart = 0;
  for (let i = 0; i < idx; i++) {
    const ch = src[i];
    if (ch === '{') {
      let header = src.slice(segStart, i).replace(/\s+/g, ' ').trim();
      if (/^else$/.test(header) && NEGATED_ELSE_OF.test(lastClosedHeader)) header = 'else /* !isSanctuary */';
      stack.push(header);
      segStart = i + 1;
    } else if (ch === '}') {
      lastClosedHeader = stack.pop() ?? '';
      segStart = i + 1;
    } else if (ch === ';') {
      segStart = i + 1;
    }
  }
  return stack;
}

export function ungovernedCalls(source: string, callee: string): number[] {
  const bare = code(source);
  const lines: number[] = [];
  const re = new RegExp(`\\b${callee}\\(`, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(bare))) {
    if (/function\s+$|import[^;]*$/.test(bare.slice(Math.max(0, m.index - 40), m.index))) continue;
    const guards = enclosingGuards(bare, m.index);
    const governed = guards.some((g) => EXCLUDES_SANCTUARY.test(g) || g === 'else /* !isSanctuary */');
    if (!governed) lines.push(bare.slice(0, m.index).split('\n').length);
  }
  return lines;
}

const src = readFileSync(ROUTE, 'utf8');

/** Every member-memory read or write the route makes with the member or session id. */
const GOVERNED_CALLS = [
  // reads
  'getUserConversationHistory',
  'loadRelationshipMemory',
  'loadSignificantMoments',
  'loadSelfletContext',
  'loadRecentDevelopmentalMemories',
  'loadMemberMemoryAtomsForPrompt',
  // writes
  'processNameChangeIfDetected',
  'ensureInitialSelflet',
  'addConversationExchange',
  'storeThemeSignal',
  'storeTrustObservation',
];

describe('Sanctuary · between route reads and writes no member memory', () => {
  it.each(GOVERNED_CALLS)('%s is called only under a guard that excludes Sanctuary', (callee) => {
    expect(code(src)).toMatch(new RegExp(`\\b${callee}\\(`));
    expect(ungovernedCalls(src, callee)).toEqual([]);
  });

  it('relationship depth is not drawn from memory in Sanctuary', () => {
    expect(code(src)).toMatch(/isSanctuary\s*\?\s*null\s*:\s*await buildRelationshipAddendumForUser\(/);
    expect(code(src).match(/buildRelationshipAddendumForUser\(/g)).toHaveLength(1);
  });

  it('selflet post-processing never receives a Sanctuary turn', () => {
    const bare = code(src);
    const def = bare.slice(bare.indexOf('const SELFLET_WRITE_ENABLED'), bare.indexOf(';', bare.indexOf('const SELFLET_WRITE_ENABLED')));
    expect(def).toMatch(EXCLUDES_SANCTUARY);
    const call = bare.indexOf('processSelfletAfterResponse(');
    expect(enclosingGuards(bare, call)).toContain('if (SELFLET_WRITE_ENABLED)');
  });

  it('same-session history remains (in-the-moment continuity is not memory recall)', () => {
    expect(code(src)).toMatch(/getConversationHistory\(safeSessionId, 20, effectiveUserId\)/);
  });
});

describe('the guard reader is lethal', () => {
  const bad = `
    if (!effectiveUserId.startsWith('anon:')) {
      relationshipMemory = await loadRelationshipMemory(effectiveUserId, {});
    }
    if (isSanctuary) { skip(); } else { await addConversationExchange(a, b, c); }
    if (isSanctuary) { await addConversationExchange(a, b, c); }
    if (!isSanctuary) try { await ensureInitialSelflet(u); } catch (e) {}
    // if (!isSanctuary) {
    await storeTrustObservation({});
  `;
  it('flags an anonymous-only guard', () => expect(ungovernedCalls(bad, 'loadRelationshipMemory')).toHaveLength(1));
  it('accepts the else of if (isSanctuary) and flags its then-branch', () =>
    expect(ungovernedCalls(bad, 'addConversationExchange')).toHaveLength(1));
  it('accepts if (!isSanctuary) try', () => expect(ungovernedCalls(bad, 'ensureInitialSelflet')).toEqual([]));
  it('is not satisfied by a comment', () => expect(ungovernedCalls(bad, 'storeTrustObservation')).toHaveLength(1));
});
