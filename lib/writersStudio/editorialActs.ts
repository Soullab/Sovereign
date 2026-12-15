/**
 * EDITORIAL ACTS — what MAIA may do in the Work conversation besides speak (founder "build it", 2026-12-15).
 *
 * The design (private notes, "Editorial Instrument", §4.2): MAIA acts through typed declarations instead of prose markers the
 * Studio has to guess at. There are exactly two, and both only DECLARE:
 *
 *   take_writer_to_passage { words }               → the page brings that passage into view, lit.
 *   offer_wording          { original, replacement } → the page shows her exact wording beside the original.
 *
 * ⛔ Neither reads anything (gate 6 holds: no section is requested, nothing reaches the model that was not already given to it),
 *    and neither writes anything. Applying is only ever the writer's own act ("Use that"), through the existing exact-placement
 *    adoption path with its exact Undo. There is deliberately no apply tool.
 * ⛔ The words she names are resolved HERE, deterministically, against the chapter she was given. Anything that does not stand
 *    exactly once in that text is dropped, never guessed at, so the page can only ever light the writer's own words.
 */

/** The fixed tool set. Stable across turns so the provider's prompt cache survives; no manuscript text ever appears in it. */
export const EDITORIAL_ACT_TOOLS = [
  {
    name: 'take_writer_to_passage',
    description: 'Bring a passage of the writer\'s chapter into view on their page, softly lit, so you are both looking at it. '
      + 'Use it whenever the conversation turns to a particular passage, including when the writer changes focus. '
      + 'words: the passage exactly as it stands in their text, copied verbatim (a sentence or a short paragraph, at most about 60 words).',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['words'],
      properties: { words: { type: 'string', description: 'Verbatim words from the writer\'s chapter.' } },
    },
    schemaEnforcement: 'required' as const,
  },
  {
    name: 'offer_wording',
    description: 'Place your exact proposed wording beside a passage on the writer\'s page, ready for them to accept with "Use that" '
      + '(they can Undo it). Use it whenever you and the writer have arrived at a concrete revision, and again each time it changes. '
      + 'original: the passage being revised, copied verbatim from their chapter. replacement: the complete new wording that would '
      + 'stand in its place, nothing else.',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['original', 'replacement'],
      properties: {
        original: { type: 'string', description: 'Verbatim words from the writer\'s chapter.' },
        replacement: { type: 'string', description: 'The complete wording that would replace them.' },
      },
    },
    schemaEnforcement: 'required' as const,
  },
];

export const EDITORIAL_ACT_NAMES = EDITORIAL_ACT_TOOLS.map((t) => t.name);

/** The tools for one turn: going to a passage is always available in Refine; offering wording only where the Work allows
 *  MAIA's example wording (a writer's "MAIA asks, never rewrites" keeps her to questions, and so to focus alone). */
export function editorialActTools(offerAllowed: boolean) {
  return offerAllowed ? EDITORIAL_ACT_TOOLS : EDITORIAL_ACT_TOOLS.filter((t) => t.name === 'take_writer_to_passage');
}

export const EDITORIAL_FOCUS_ONLY_INSTRUCTION = [
  'You can act on the writer\'s page, not only describe it. When the conversation turns to a particular passage, call',
  'take_writer_to_passage with its exact words, copied character for character: the page brings it into view for both of you.',
  'Never ask the writer to select text or press a button to bring a passage to you.',
].join(' ');

/** How MAIA is told to use them (appended to the Work instructions only when the tools are sent). */
export const EDITORIAL_ACTS_INSTRUCTION = [
  'You can act on the writer\'s page, not only describe it. When the conversation turns to a particular passage, call',
  'take_writer_to_passage with its exact words: the page brings it into view for both of you. When you offer a concrete revision,',
  'call offer_wording with the exact original and your complete replacement: it appears beside the original on their page, and the',
  'writer accepts it by saying "Use that" (with Undo). Keep talking as you normally would; these are gestures, not your reply.',
  'Never ask the writer to select text or press a button to bring a passage to you. Never say you cannot put wording on their page.',
  'Copy the writer\'s words exactly, character for character, from the chapter you were given.',
].join(' ');

export const MAX_ACT_WORDS = 1200;

export type RawAct = { name: string; input: unknown };

/** Resolved acts, as stored with her answer and as the page receives them. */
export type EditorialAct =
  | { kind: 'focus'; sectionId: string; exact: string }
  | { kind: 'offer'; sectionId: string; exact: string; replacement: string };

const fold = (c: string): string => {
  if (/[“”„‟"]/.test(c)) return '"';
  if (/[‘’‚‛']/.test(c)) return "'";
  if (/[—–‐‑-]/.test(c)) return '-';
  if (/\s/.test(c)) return ' ';
  return c.toLowerCase();
};

/** Fold a text for matching, keeping for every folded character the index it came from. Runs of space fold to one. */
function folded(text: string): { s: string; at: number[] } {
  let s = ''; const at: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const f = fold(text[i]!);
    if (f === ' ' && (s.length === 0 || s.endsWith(' '))) continue;
    s += f; at.push(i);
  }
  return { s, at };
}

/** The writer's own words that `words` names: exact once, else the same letters ignoring case, quote, dash and spacing style,
 *  once. Returns the span exactly as it stands in `body`, or null when absent or ambiguous. */
export function resolveWords(body: string, words: string): string | null {
  const w = words.trim();
  if (w.length < 4 || w.length > MAX_ACT_WORDS) return null;
  const first = body.indexOf(w);
  if (first >= 0) return body.indexOf(w, first + 1) < 0 ? w : null;
  const b = folded(body); const q = folded(w).s.trim();
  if (q.length < 4) return null;
  const hit = b.s.indexOf(q);
  if (hit < 0 || b.s.indexOf(q, hit + 1) >= 0) return null;
  const start = b.at[hit]!; const end = b.at[hit + q.length - 1]! + 1;
  return body.slice(start, end);
}

/** Resolve her raw tool calls against the chapter she was given. Unknown, malformed, unresolvable or no-op acts are dropped. */
export function resolveActs(raw: readonly RawAct[], sectionId: string | null, body: string | null): EditorialAct[] {
  if (!sectionId || typeof body !== 'string' || body.length === 0) return [];
  const out: EditorialAct[] = [];
  for (const a of raw) {
    const input = (a.input ?? {}) as Record<string, unknown>;
    if (a.name === 'take_writer_to_passage' && typeof input.words === 'string') {
      const exact = resolveWords(body, input.words);
      if (exact) out.push({ kind: 'focus', sectionId, exact });
    } else if (a.name === 'offer_wording' && typeof input.original === 'string' && typeof input.replacement === 'string') {
      const exact = resolveWords(body, input.original);
      const replacement = input.replacement.trim();
      if (exact && replacement.length > 0 && replacement.length <= MAX_ACT_WORDS && replacement !== exact) {
        out.push({ kind: 'offer', sectionId, exact, replacement });
      }
    }
  }
  return out.slice(-4);
}

/** Read stored acts back from a turn's provenance (shape-checked; anything else is ignored). */
export function actsOf(provenance: unknown): EditorialAct[] {
  const acts = (provenance as { acts?: unknown } | null)?.acts;
  if (!Array.isArray(acts)) return [];
  return acts.filter((a): a is EditorialAct => {
    const x = a as Record<string, unknown>;
    return typeof x?.sectionId === 'string' && typeof x.exact === 'string'
      && (x.kind === 'focus' || (x.kind === 'offer' && typeof x.replacement === 'string'));
  });
}

/** The act the page follows for a reply: the last offer, else the last focus. */
export function leadingAct(acts: readonly EditorialAct[]): EditorialAct | null {
  for (let i = acts.length - 1; i >= 0; i -= 1) if (acts[i]!.kind === 'offer') return acts[i]!;
  return acts.length > 0 ? acts[acts.length - 1]! : null;
}
