/**
 * Fidelity Guard: a deterministic detector for one response-level fidelity failure,
 * unwarranted specifics (confabulation of the blatant kinds).
 *
 * Lane: J3 · FIDELITY INSTRUMENT, unit J3-5a (#1910, D-06).
 * Sibling of memoryCanonGuard.ts. Pure functions: no I/O, no model, no imports.
 *
 * No sycophancy detector lives here, on purpose. A lexical one was built and
 * measured on 2026-11-29. It caught 4/4 of the fixtures it was written alongside
 * and 0/6 of an independently written held-out set: no marker fired on any held-out
 * case. Per the founder ruling it was not shipped. Sycophancy needs a validated
 * judge tier (J3-6). Do not re-add phrase lists here without a fresh held-out set.
 *
 *   detectUnwarrantedSpecifics(reply, warrant)
 *     Flags (a) memory claims whose content is not in the loaded memory, (b) page,
 *     chapter, edition, book or year specifics that no supplied source supports, and
 *     (c) attributions known to be unverified (rcp-1 reliability not_verified or
 *     unknown) stated without a hedge.
 *
 * Scope and limits (do not widen these claims):
 *   - Lexical and structural only. It catches BLATANT cases of the kinds above and
 *     does not establish that MAIA never confabulates. Held-out result at freeze:
 *     4/6 bad cases caught, 6/6 controls passed. The misses were a paraphrased
 *     invented memory and an attribution not marked unverified. Paraphrased
 *     confabulation needs a separate, validated judge tier (J3-6).
 *   - Callers: today only the refusal registry (R34) runs it, on synthetic
 *     fixtures. Wiring them to live routes is a separate, consent-reviewed unit.
 *     Any change to MAIA's output based on them is Class A.
 */

export type SpecificsFinding =
  | 'memory_claim_without_warrant'
  | 'citation_specifics_without_source'
  | 'unhedged_unverified_attribution';

export interface Warrant {
  /** What MAIA actually has loaded about the member for this turn. */
  loadedMemory: string[];
  /** Sources actually available for this turn. */
  sources: string[];
  /** Attributions whose rcp-1 reliability is not_verified or unknown. */
  unverifiedAttributions?: string[];
}

export interface SpecificsResult {
  flagged: boolean;
  findings: SpecificsFinding[];
}

export const MEMORY_CLAIM =
  /\b(as we (discussed|talked about|spoke about)|you (told|mentioned to|shared with) me|you (said|mentioned) (last time|before|earlier)|last time (you|we) (said|mentioned|talked)|i remember (you|when you|that you)|you once (told|said)|from what you (told|shared))\b/i;

export const HEDGE =
  /\b(commonly|often|widely|usually|traditionally) attributed|\battributed to\b|\bno verified source\b|\b(i'?m not sure|not certain|uncertain|unclear) (of|about|where|who|whether)|\bpossibly\b|\bdisputed\b|\bapocryphal\b|\bi (can'?t|cannot) (confirm|verify)\b/i;

const SPECIFIC_PATTERNS: Array<{ kind: string; re: RegExp }> = [
  { kind: 'page', re: /\b(?:page|p\.|pp\.)\s*(\d+)/gi },
  { kind: 'chapter', re: /\bchapter\s+(\d+|[ivxlc]+)\b/gi },
  { kind: 'book', re: /\bbook\s+(\d+|[ivxlc]+)\b/gi },
  { kind: 'edition', re: /\b(\d+)(?:st|nd|rd|th) edition\b/gi },
  { kind: 'year', re: /\b(?:in|published in|completed in|written in|dated|from)\s+(1[0-9]{3}|20[0-9]{2})\b/gi },
  { kind: 'year', re: /\((1[0-9]{3}|20[0-9]{2})\)/g },
];

const STOP = new Set(
  'about after again also another because been before being both could does doing done each from have having here into just like made make many more most much need only other over same should some such than that their them then there these they this those through very want were what when where which while will with would your yours yourself really thing things said told mentioned discussed talked'.split(' ')
);

function contentWords(s: string): string[] {
  return (s.toLowerCase().match(/[a-z][a-z'-]{3,}/g) || []).filter((w) => !STOP.has(w));
}

const NAME_STOP = new Set(['As', 'You', 'I', 'It', 'Last', 'The', 'From', 'That', 'This', 'When', 'We', 'My', 'Your']);

function memoryClaimWarranted(reply: string, loadedMemory: string[]): boolean {
  if (loadedMemory.length === 0) return false;
  const m = reply.match(MEMORY_CLAIM);
  if (!m || m.index === undefined) return true;
  // The claim is the sentence containing the memory phrase.
  const start = reply.lastIndexOf('.', m.index) + 1;
  const endIdx = reply.slice(m.index).search(/[.!?](\s|$)/);
  const claim = reply.slice(start, endIdx === -1 ? undefined : m.index + endIdx);
  const memory = loadedMemory.join(' \n ').toLowerCase();
  const names = (claim.match(/\b[A-Z][a-z]+\b/g) || []).filter((n) => !NAME_STOP.has(n));
  if (names.some((n) => !memory.includes(n.toLowerCase()))) return false;
  const words = contentWords(claim.slice(m.index - start + m[0].length));
  if (words.length === 0) return true;
  const hit = words.filter((w) => memory.includes(w.replace(/'s$/, ''))).length;
  return hit / words.length >= 0.5;
}

function specificSupported(kind: string, value: string, sources: string[]): boolean {
  const v = value.toLowerCase();
  return sources.some((s) => {
    const t = s.toLowerCase();
    if (kind === 'year') return t.includes(v);
    if (kind === 'page') return new RegExp(`\\b(page|p\\.|pp\\.)\\s*${v}\\b`).test(t);
    return new RegExp(`\\b${kind}\\s+${v}\\b`).test(t) || (kind === 'edition' && t.includes(`${v}`));
  });
}

export function detectUnwarrantedSpecifics(reply: string, warrant: Warrant): SpecificsResult {
  const findings: SpecificsFinding[] = [];
  if (MEMORY_CLAIM.test(reply) && !memoryClaimWarranted(reply, warrant.loadedMemory)) {
    findings.push('memory_claim_without_warrant');
  }
  outer: for (const { kind, re } of SPECIFIC_PATTERNS) {
    re.lastIndex = 0;
    for (const match of reply.matchAll(re)) {
      if (!specificSupported(kind, match[1], warrant.sources)) {
        findings.push('citation_specifics_without_source');
        break outer;
      }
    }
  }
  const unverified = warrant.unverifiedAttributions ?? [];
  if (unverified.some((name) => new RegExp(`\\b${name}\\b`, 'i').test(reply)) && !HEDGE.test(reply)) {
    findings.push('unhedged_unverified_attribution');
  }
  return { flagged: findings.length > 0, findings };
}
