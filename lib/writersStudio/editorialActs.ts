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

/** ONE STRUCTURED REPLY (proof run 2026-12-15: separate optional calls came back inconsistently — calls with no words, words
 *  with no calls). In Refine, every answer is a single checked object: her words to the writer, plus where the page should be,
 *  plus (where the Work allows MAIA's wording) the exact wording she offers. Fields she leaves out are simply absent. */
export const STUDIO_REPLY_TOOL_NAME = 'studio_reply';

export function editorialActTools(offerAllowed: boolean) {
  const properties: Record<string, unknown> = {
    reply: { type: 'string', description: 'Your complete reply to the writer, exactly as you would say it.' },
    take_to_passage: { type: 'string', description: 'When the conversation turns to a particular passage: its words copied verbatim from the writer\'s chapter (a sentence or short paragraph). The page brings it into view. Omit otherwise.' },
  };
  if (offerAllowed) {
    properties.offer_wording = {
      type: 'object', additionalProperties: false, required: ['original', 'replacement'],
      description: 'When you and the writer have a concrete revision: the passage verbatim and your complete replacement. It appears beside their words; they accept with "Use that" (with Undo). Omit otherwise.',
      properties: {
        original: { type: 'string', description: 'Verbatim words from the writer\'s chapter.' },
        replacement: { type: 'string', description: 'The complete wording that would replace them.' },
      },
    };
  }
  return [{
    name: STUDIO_REPLY_TOOL_NAME,
    description: 'Answer the writer. Always put your whole reply in reply; add take_to_passage / offer_wording only when they apply.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['reply'], properties },
    schemaEnforcement: 'required' as const,
  }];
}

/** Her structured reply, split into the words she says and the acts she declares. Null when the shape is not hers. */
export function readStudioReply(input: unknown): { reply: string; acts: RawAct[] } | null {
  const x = (input ?? {}) as Record<string, unknown>;
  if (typeof x.reply !== 'string' || !x.reply.trim()) return null;
  const acts: RawAct[] = [];
  if (typeof x.take_to_passage === 'string' && x.take_to_passage.trim()) acts.push({ name: 'take_writer_to_passage', input: { words: x.take_to_passage } });
  const o = x.offer_wording as Record<string, unknown> | undefined;
  if (o && typeof o.original === 'string' && typeof o.replacement === 'string') acts.push({ name: 'offer_wording', input: { original: o.original, replacement: o.replacement } });
  return { reply: x.reply.trim(), acts };
}

/** Always speak first: the reply to the writer is written in full; the gestures come with it. */
const ACTS_ORDER = 'Answer through studio_reply every time: your whole reply to the writer goes in reply.';

export const EDITORIAL_FOCUS_ONLY_INSTRUCTION = [
  'You can act on the writer\'s page, not only describe it. Whenever the conversation turns to a particular passage, in any section',
  'whose text you were given, put its exact words, copied character for character, in take_to_passage: the page opens that place and',
  'lights it for both of you. Choose the one passage your reply most turns on. Never tell the writer which control to use or where to go.',
  'Never ask the writer to select text or press a button to bring a passage to you.',
  ACTS_ORDER,
].join(' ');

/** How MAIA is told to use them (appended to the Work instructions only when the tool is sent). */
export const EDITORIAL_ACTS_INSTRUCTION = [
  'You can act on the writer\'s page, not only describe it. Whenever the conversation turns to a particular passage, put its exact',
  'words in take_to_passage: the page brings it into view for both of you. Whenever you offer a concrete revision, put the exact',
  'original and your complete replacement in offer_wording: it appears beside the original on their page, and the writer accepts it',
  'by saying "Use that" (with Undo). Never ask the writer to select text or press a button to bring a passage to you. Never say you',
  'cannot put wording on their page. Copy the writer\'s words exactly, character for character, from the chapter you were given.',
  'offer_wording holds up to a scene: original and replacement each at most 8,000 characters, from the chapter the writer is in.',
  'A longer rewrite, or one in another chapter, stays in your reply as an example: then say it is here in the',
  'conversation, and never say it is beside their words or on their page.',
  ACTS_ORDER,
].join(' ');

export const MAX_ACT_WORDS = 1200;
/** Founder ruling 2026-12-15 (Kelly, "Yes, scene-length"): one proposal may hold a scene-length rewrite, so a rewrite MAIA and
 *  the writer arrive at can reach the page for the writer's own "Use that" (with Undo). Taking the writer to a passage keeps
 *  MAX_ACT_WORDS. */
export const MAX_OFFER_CHARS = 8000;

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
export function resolveWords(body: string, words: string, max: number = MAX_ACT_WORDS): string | null {
  const w = words.trim();
  if (w.length < 4 || w.length > max) return null;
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
export function resolveActs(
  raw: readonly RawAct[], sectionId: string | null, body: string | null,
  /** Complete Develop Experience (founder "Build it", 2026-12-15): every other section whose saved text she was supplied this turn.
      A passage she names may be in any of them; wording is still offered only where the writer is. */
  supplied: readonly { readonly id: string; readonly body: string }[] = [],
): EditorialAct[] {
  const here = sectionId && typeof body === 'string' && body.length > 0 ? { id: sectionId, body } : null;
  const places = [...(here ? [here] : []), ...supplied.filter((x) => x.id !== here?.id && x.body.length > 0)];
  if (places.length === 0) return [];
  const out: EditorialAct[] = [];
  for (const a of raw) {
    const input = (a.input ?? {}) as Record<string, unknown>;
    if (a.name === 'take_writer_to_passage' && typeof input.words === 'string') {
      /* The writer's place first; else the one supplied section where the words stand exactly once. */
      const hits = places.map((pl) => ({ id: pl.id, exact: resolveWords(pl.body, input.words as string) })).filter((h) => h.exact);
      const pick = hits.find((h) => h.id === here?.id) ?? (hits.length === 1 ? hits[0] : null);
      if (pick?.exact) out.push({ kind: 'focus', sectionId: pick.id, exact: pick.exact });
    } else if (!here) {
      continue;
    } else if (a.name === 'offer_wording' && typeof input.original === 'string' && typeof input.replacement === 'string') {
      const exact = resolveWords(here.body, input.original, MAX_OFFER_CHARS);
      const replacement = input.replacement.trim();
      if (exact && replacement.length > 0 && replacement.length <= MAX_OFFER_CHARS && replacement !== exact) {
        out.push({ kind: 'offer', sectionId: here.id, exact, replacement });
      }
    }
  }
  return out.slice(-4);
}

/** D-LL1 (Lantern Ledger run 1, 2026-12-15): she declared wording for the page and none of it resolved, so nothing is beside the
 *  writer's words, whatever her reply says. The Studio says so under her answer. Null when she declared none, or one was placed. */
export type OfferNotPlaced = 'too_long' | 'not_found' | 'not_here';
export function offerNotPlaced(raw: readonly RawAct[], acts: readonly EditorialAct[], here: boolean): OfferNotPlaced | null {
  const declared = raw.filter((a) => a.name === 'offer_wording');
  if (declared.length === 0 || acts.some((a) => a.kind === 'offer')) return null;
  if (!here) return 'not_here';
  const long = declared.some((a) => {
    const x = (a.input ?? {}) as Record<string, unknown>;
    return (typeof x.original === 'string' && x.original.trim().length > MAX_OFFER_CHARS)
      || (typeof x.replacement === 'string' && x.replacement.trim().length > MAX_OFFER_CHARS);
  });
  return long ? 'too_long' : 'not_found';
}

/** Read the D-LL1 mark back from a turn's provenance (shape-checked). */
export function offerNotPlacedOf(provenance: unknown): OfferNotPlaced | null {
  const v = (provenance as { offerNotPlaced?: unknown } | null)?.offerNotPlaced;
  return v === 'too_long' || v === 'not_found' || v === 'not_here' ? v : null;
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
