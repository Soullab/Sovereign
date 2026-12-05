/**
 * Standing of a design-record document (Team Library WU-2, Soullab/Sovereign#2422).
 *
 * Answers "what is this document's standing?" by fixed, explainable rules, never by a model:
 *
 *   ruled · code_exists · designed · held · considered · superseded · unclassified
 *
 * Rules:
 *   - Evidence is read only from a document's own status line (a `Status:` or `Standing:`
 *     key-value line, or front matter, in its first 40 lines), its folder and filename, and
 *     whether code paths it names exist at the pinned repository version.
 *   - When the evidence is unclear, the label is WEAKER, never stronger. A status line that
 *     both asserts and hedges a ruling ("pending ratification") is not a ruling.
 *   - "code_exists" means named files exist at that version. It never means "live": this
 *     module has no runtime evidence and makes no runtime claim.
 *   - A standing is derived and labelled as such. It is NOT the WU-1 authority state, which
 *     only the founder sets. A founder-set authority overrides it (see applyAuthority).
 *   - Every result carries its reasons, so a reader can see why it got its label.
 *
 * Pure: no IO. The caller supplies `pathExists` for the pinned version.
 */
import type { AuthorityState } from './authority';

export const STANDINGS = ['ruled', 'code_exists', 'designed', 'held', 'considered', 'superseded', 'unclassified'] as const;
export type Standing = (typeof STANDINGS)[number];

/** How each standing is shown. "code_exists" is deliberately not "implemented" or "live". */
export const STANDING_LABELS: Record<Standing, string> = {
  ruled: 'Ruled',
  code_exists: 'Code exists (not verified live)',
  designed: 'Designed (no matching code found)',
  held: 'Held',
  considered: 'Considered (not decided)',
  superseded: 'Superseded or historical',
  unclassified: 'Standing not established',
};

export interface StandingResult {
  standing: Standing;
  reasons: string[];
}

export interface ClassifyInput {
  /** Repository path, e.g. docs/design/FOO.md. */
  path: string;
  text: string;
  /** Does this repository path exist at the pinned version? */
  pathExists: (repoPath: string) => boolean;
}

const HEADER_LINES = 40;
const MAX_QUOTE = 120;

/** The priority log: a dated record of rulings, classified passage by passage. */
export const PRIORITY_LOG_PATH = 'docs/PRIORITY_THREAD_LOG.md';

const DESIGN_FOLDERS = ['docs/design/', 'docs/specs/'];

const CODE_PATH_RE = /(?<![\w/.-])(?:\.\/)?((?:lib|app|components|scripts|database|config|hooks|services|contexts|types|utils|backend|ios|android)\/[A-Za-z0-9_.@()[\]\/-]*?[A-Za-z0-9_\]\)-]\.(?:tsx?|jsx?|mjs|cjs|sql|sh|py|swift))(?![A-Za-z0-9])/g;

const STATUS_LINE_RE = /^\s*(?:[>*_-]\s*)*(?:\*\*|__)?\s*(status|standing)\s*(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*(.+)$/i;

/** A superseded status: the word leads the status, or it names a successor. */
const SUPERSEDED_LEAD_RE = /^[^A-Za-z]*(superseded|deprecated|archived|retired|obsolete|historical)\b/i;
const SUPERSEDED_BY_RE = /\b(superseded|replaced)\s+by\b/i;
/** A header line that is itself a superseded marker (a heading, quote or bold line). */
const SUPERSEDED_MARKER_RE = /^\s*(?:#{1,6}\s+|>\s*|\*\*)\W*(SUPERSEDED|DEPRECATED|ARCHIVED)\b/;
const HELD_RE = /\bHOLD\b|\bHELD\b|\bon hold\b/;
/** A hold that has been lifted is not a hold. */
const HOLD_LIFTED_RE = /\b(HOLD|held)\s+(lifted|released|cleared|removed|ended)\b|\bno longer (on hold|held)\b|\bunheld\b/i;
const HELD_MARKER_RE = /^\s*(?:#{1,6}\s+|>\s*|\*\*)\W*(?:ON HOLD|HELD|HOLD)\b/;
const RULED_RE = /\bfounder-ratified\b|\bratified\b|\bRULED\b|\bruling\b/gi;
/** Words near a ruling term that hedge or negate it: then it is not a ruling. */
const HEDGE_RE = /\b(pending|awaiting|candidate|draft|proposed|proposal|not|no|un|before|until|requested|required|needed|needs|open|opened|submitted|seeking|for|withdrawn|rejected|revoked|declined|ready|out|prepar\w*)\b|unratified|\bpre-ratif/i;
/** Written under, through or after someone else's ruling: derivative, not itself a ruling. */
const DERIVATIVE_RE = /\b(under|through|per|following|after|pursuant to|within)\s+(?:the\s+|a\s+)?(?:[\w-]+\s+){0,2}(ratified|ruled|ruling)\b/i;
const HEDGE_BEFORE = 40;
const HEDGE_AFTER = 20;
const CONSIDERED_STATUS_RE = /\b(draft|candidate|proposed|proposal|research|open|exploratory|assessment|review|planning|prototype)\b/i;
const CONSIDERED_NAME_RE = /(ASSESSMENT|CENSUS|PROPOSAL|REVIEW|AUDIT|RESEARCH|OPTIONS|EXPLORATION|CANDIDATE|DRAFT)/i;

function quote(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > MAX_QUOTE ? `${t.slice(0, MAX_QUOTE - 1)}…` : t;
}

function headerLines(text: string): string[] {
  return text.split(/\r?\n/).slice(0, HEADER_LINES);
}

/** The first status or standing value in the header, if any. */
export function statusLine(text: string): string | null {
  for (const line of headerLines(text)) {
    const m = STATUS_LINE_RE.exec(line);
    if (m && m[2].trim() && !m[2].trim().startsWith('|')) return m[2].replace(/\*\*|__/g, '').trim();
  }
  return null;
}

/** Code paths a document names, deduplicated, in order of first mention. */
export function namedCodePaths(text: string): string[] {
  const seen = new Set<string>();
  for (const m of text.matchAll(CODE_PATH_RE)) {
    const p = m[1].replace(/^\.\//, '');
    if (!p.includes('..') && !p.includes('*')) seen.add(p);
  }
  return [...seen];
}

/**
 * The first ruling term in this text that nothing near it hedges, negates or makes
 * derivative ("awaiting founder ruling", "ruled out", "under the ratified plan" all fail).
 */
export function unhedgedRuling(text: string): string | null {
  for (const m of text.matchAll(RULED_RE)) {
    const at = m.index ?? 0;
    const window = text.slice(Math.max(0, at - HEDGE_BEFORE), at + m[0].length + HEDGE_AFTER);
    if (!HEDGE_RE.test(window) && !DERIVATIVE_RE.test(window)) return m[0];
  }
  return null;
}

function isHeld(text: string): boolean {
  return HELD_RE.test(text) && !HOLD_LIFTED_RE.test(text);
}

export function classifyDocument({ path, text, pathExists }: ClassifyInput): StandingResult {
  const status = statusLine(text);
  const said = status ? `status line: "${quote(status)}"` : null;
  const header = headerLines(text);

  if (status && (SUPERSEDED_LEAD_RE.test(status) || SUPERSEDED_BY_RE.test(status))) return { standing: 'superseded', reasons: [said!] };
  const supersededLine = header.find((l) => SUPERSEDED_MARKER_RE.test(l) || SUPERSEDED_BY_RE.test(l));
  if (supersededLine) return { standing: 'superseded', reasons: [`header marks it superseded: "${quote(supersededLine)}"`] };
  if (status && isHeld(status)) return { standing: 'held', reasons: [said!] };
  const heldLine = header.find((l) => HELD_MARKER_RE.test(l) && !HOLD_LIFTED_RE.test(l));
  if (heldLine) return { standing: 'held', reasons: [`header marks a hold: "${quote(heldLine)}"`] };
  if (status && unhedgedRuling(status)) return { standing: 'ruled', reasons: [said!] };

  // An assessment, audit, review or proposal is about something; it is not a design and
  // its mentions of code say nothing about whether it was built.
  const base = path.split('/').pop() ?? path;
  if (CONSIDERED_NAME_RE.test(base)) return { standing: 'considered', reasons: [`filename marks it as an assessment or proposal (${base})`, ...(said ? [said] : [])] };

  const named = namedCodePaths(text);
  const existing = named.filter((p) => pathExists(p));
  // At least two named files must exist, and at least half of what it names: one mention
  // is too little to call a design built, and a design that cites the code it builds on
  // while proposing new files is not "code exists". (A calibration choice, see the PR.)
  if (existing.length >= 2 && existing.length * 2 >= named.length) {
    const shown = existing.slice(0, 3).map((p) => `\`${p}\``).join(', ');
    return {
      standing: 'code_exists',
      reasons: [`${existing.length} of ${named.length} named code paths exist at this version (${shown}${existing.length > 3 ? ', …' : ''})`, ...(said ? [said] : [])],
    };
  }

  const inDesign = DESIGN_FOLDERS.some((f) => path.startsWith(f));
  if (inDesign && existing.length === 0) {
    const why = named.length === 0 ? 'design folder; names no code paths' : `design folder; none of ${named.length} named code paths exist at this version`;
    return { standing: 'designed', reasons: [why, ...(said ? [said] : [])] };
  }
  if (status && CONSIDERED_STATUS_RE.test(status)) {
    return { standing: 'considered', reasons: [said!, ...(existing.length ? [`${existing.length} of ${named.length} named code paths exist`] : [])] };
  }
  if (existing.length > 0) {
    // Some named code exists but too little to judge either way: say so, claim nothing.
    return { standing: 'unclassified', reasons: [`${existing.length} of ${named.length} named code paths exist: too little to judge`, ...(said ? [said] : [])] };
  }
  const canonNote = path.startsWith('docs/canon/') && status && /^canon\b/i.test(status) ? ' (canon folder, but no ratification marker)' : '';
  return { standing: 'unclassified', reasons: [said ? `${said}${canonNote || ' (no rule matched)'}` : 'no status line, and no rule matched'] };
}

/**
 * The priority log holds many dated entries, and a passage can span several. Each entry
 * in the passage is classified on its own and cited by its heading, so one passage can
 * yield a ruling and a hold. A passage with neither is 'considered'.
 */
export function classifyLogPassage(passage: string): StandingResult[] {
  const segments = passage.split(/^(?=#{1,6}\s)/m).map((seg) => {
    const first = seg.split(/\r?\n/, 1)[0].trim();
    const heading = /^#{1,6}\s/.test(first) ? first.replace(/^#{1,6}\s+/, '') : null;
    return { seg, cite: heading ? `entry "${quote(heading)}"` : 'an entry whose heading falls before this passage' };
  });
  const found = new Map<'held' | 'ruled', string[]>();
  for (const { seg, cite } of segments) {
    if (isHeld(seg)) found.set('held', [...(found.get('held') ?? []), `priority log records a hold in ${cite}`]);
    const ruling = unhedgedRuling(seg);
    if (ruling) found.set('ruled', [...(found.get('ruled') ?? []), `priority log records a ruling ("${quote(ruling)}") in ${cite}`]);
  }
  if (found.size === 0) return [{ standing: 'considered', reasons: ['priority log passage with no unhedged ruling or hold'] }];
  return [...found.entries()].map(([standing, reasons]) => ({ standing, reasons }));
}

/**
 * A founder-set WU-1 authority state overrides the derived standing, and says so. The
 * default 'working' state is not a founder act and overrides nothing.
 */
export function applyAuthority(derived: StandingResult, authority: AuthorityState | null | undefined): StandingResult {
  switch (authority) {
    case 'foundational':
    case 'current':
      return { standing: 'ruled', reasons: [`founder set authority: ${authority}`, ...derived.reasons.map((r) => `derived: ${r}`)] };
    case 'historical':
    case 'superseded':
      return { standing: 'superseded', reasons: [`founder set authority: ${authority}`, ...derived.reasons.map((r) => `derived: ${r}`)] };
    case 'exploratory':
      return { standing: 'considered', reasons: [`founder set authority: ${authority}`, ...derived.reasons.map((r) => `derived: ${r}`)] };
    default:
      return derived;
  }
}
