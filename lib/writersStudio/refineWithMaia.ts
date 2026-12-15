/**
 * Refine with MAIA (founder direction 2026-12-15, Kelly in session: "a process where we choose a focus that allows MAIA to go
 * from instance to instance along a chapter until all are resolved").
 *
 * One instrument: locate, illuminate, explore, resolve, continue. The writer (or MAIA, or the work itself in conversation) names a
 * focus; MAIA lists the passages that bear on it, each quoted exactly; the Studio keeps only those whose words it can find once in
 * the writer's current text; then the writer goes through them one at a time. Each stop is held on the page, in view, and MAIA is
 * asked about that passage in the same conversation, so her understanding carries from one stop to the next. Nothing reaches the
 * page except through the existing acceptance path; Undo stays where it is. The writer moves on with Next, or by saying so.
 *
 * Client state only (sessionStorage, per manuscript): the focus, the verified stops and where the writer is. No new table.
 */
import { locateAnchor } from '@/lib/writersStudio/developmentPlan';

export type RefineStop = { sectionId: string; words: string };
export type Refinement = { focus: string; stops: RefineStop[]; at: number; unfound: number };

export const REFINE_KEY = (manuscriptId: string): string => `ws-refine:${manuscriptId}`;
export const REFINE_EVENT = 'ws-refine-change';

const WALK = /\[\[\s*studio\s*:\s*walk\s*:\s*([A-Za-z0-9_-]{1,52})\s*\|\s*([^\]]{12,420}?)\s*\]\]/g;
const FOCUS = /\[\[\s*studio\s*:\s*walk-focus\s*:\s*([^\]]{2,80}?)\s*\]\]/;

/** Security review 2026-12-15: the focus name is MAIA's own words and is later carried into questions sent in the writer's
    name, so only a short plain phrase survives: letters, digits, spaces and light punctuation, one line, at most 60 characters. */
export function cleanFocus(raw: string | null | undefined): string | null {
  const t = (raw ?? '').replace(/[^\p{L}\p{N} ,'’&-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
  return t.length >= 2 ? t : null;
}

/** The passages MAIA listed in one reply, in her order, and the focus she named. */
export function parseRefineList(body: string): { focus: string | null; stops: RefineStop[] } {
  const stops: RefineStop[] = [];
  for (const m of body.matchAll(WALK)) {
    const words = m[2].trim().replace(/^["“]|["”]$/g, '').trim();
    if (words.length >= 12 && words.length <= 360 && !stops.some((s) => s.sectionId === m[1] && s.words === words)) {
      stops.push({ sectionId: m[1], words });
    }
  }
  const focus = cleanFocus(body.match(FOCUS)?.[1]);
  return { focus, stops: stops.slice(0, 24) };
}

/** Remove the list markers from what the writer reads. */
export function stripRefineMarkers(body: string): string {
  return body.replace(WALK, '').replace(new RegExp(FOCUS.source, 'g'), '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Keep only stops whose exact words occur once in the writer's current text; count the rest. */
export function verifyStops(stops: readonly RefineStop[], bodyOf: (sectionId: string) => string | undefined): { kept: RefineStop[]; unfound: number } {
  const kept: RefineStop[] = [];
  let unfound = 0;
  for (const s of stops) {
    const body = bodyOf(s.sectionId);
    if (body !== undefined && locateAnchor(body, s.words).ok) kept.push(s);
    else unfound += 1;
  }
  return { kept, unfound };
}

/** Whether a stop's words still stand on the page as they were (kept), or were changed by the writer. */
export function stopChanged(stop: RefineStop, bodyOf: (sectionId: string) => string | undefined): boolean {
  const body = bodyOf(stop.sectionId);
  return body === undefined || !locateAnchor(body, stop.words).ok;
}

/** What is asked of MAIA on arriving at a stop: the focus and the place carry, so the writer never has to repeat them. */
export function stopQuestion(r: Refinement): string {
  const stop = r.stops[r.at];
  return `Refining for ${r.focus}, passage ${r.at + 1} of ${r.stops.length}: “${stop.words}” What do you notice here in light of that focus, and what would you suggest? If it is already right, say so.`;
}

/** The writer's own words for going on, while a refinement is open. */
export function asksForNext(message: string): boolean {
  const t = message.normalize('NFKC').toLowerCase().replace(/[’']/g, "'").replace(/[.!\s]+$/g, '').trim();
  return /^(?:ok(?:ay)?[, ]+|good[, ]+|great[, ]+|thanks[, ]+)?(?:next|next one|next passage|let's move on|let us move on|move on|go on|on to the next(?: one)?)$/.test(t);
}

/** Founder walk 2026-12-15: the writer asks to be taken through passages for a focus ("one at a time", "take me through"). */
export function asksForWalk(message: string): boolean {
  const t = message.normalize('NFKC').toLowerCase();
  return /\bone (?:at a time|by one)\b|\b(?:take|walk|lead|guide) me through\b|\bgo through (?:them|each|every|all)\b/.test(t);
}

/** Closes the prompt on the turn where the writer asks for a walk, so the list arrives on THIS reply, whatever came before. */
export const REFINE_START_INSTRUCTION =
  'THIS TURN STARTS REFINE WITH MAIA. The writer has asked to be taken through passages one at a time. This reply must carry the [[studio:walk-focus:…]] marker and one [[studio:walk:…]] marker for every passage you will take them through, in order, with exact words from the chapter, even if earlier in this conversation you were discussing passages without markers. Give a brief account of what you looked for and how many you found, and do not begin on the first passage: the Studio brings the writer there.';

export function readRefinement(manuscriptId: string): Refinement | null {
  try {
    const raw = window.sessionStorage.getItem(REFINE_KEY(manuscriptId));
    if (!raw) return null;
    const v = JSON.parse(raw) as Refinement;
    if (!v || typeof v.focus !== 'string' || !Array.isArray(v.stops) || typeof v.at !== 'number') return null;
    return v;
  } catch { return null; }
}

export function writeRefinement(manuscriptId: string, r: Refinement | null): void {
  try {
    if (r) window.sessionStorage.setItem(REFINE_KEY(manuscriptId), JSON.stringify(r));
    else window.sessionStorage.removeItem(REFINE_KEY(manuscriptId));
  } catch { /* the walk simply ends */ }
  try { window.dispatchEvent(new Event(REFINE_EVENT)); } catch { /* ignore */ }
}

/** The instruction MAIA receives in the Work conversation (an addition to the Studio action instructions). */
export const REFINE_INSTRUCTION = [
  'REFINE WITH MAIA: when the writer asks to work through a chapter or the book for a focus (an issue, a quality, a thread), one passage at a time, or when you see a pattern worth following and the writer agrees, list the passages that bear on that focus, in the order you would take them, most important first.',
  'This is the one exception to the single-marker limit above, and in that case the markers are required: without them the Studio cannot take the writer from passage to passage. In that reply, do not begin on the first passage; give the brief account and the list. The Studio then brings the writer to the first passage and asks you about it there.',
  'Write one marker per passage, each on its own line at the end of your reply: [[studio:walk:SECTIONID|an exact sentence from that passage]], with the section id from the text you were given and words copied exactly from it. Add one line [[studio:walk-focus:a short name for the focus]].',
  'Only list passages whose words you can see in the text supplied this turn. If you have not been given the text the writer means, say what you would need to read instead of listing.',
  'Before the markers, say briefly what you looked for, how many passages you found, and what you did not examine. Name a focus the work itself suggests when the writer leaves it open.',
  'When the writer arrives at a passage, attend to that passage only: what you notice, why it matters for the focus, and a possible refinement when one is warranted; say plainly when it is already right. The writer decides; they move on when they choose.',
].join('\n');

/* Founder ruling 2026-12-15 ("Yes, lock it"): the first version of Refine with MAIA is open in Chapter 1 only. The gate is
   held in three places: MAIA is told about the walk only there, the Studio starts a walk only when the writer is there and
   every passage is there, and it moves only to passages there. Elsewhere she says so plainly. */
export function isChapterOne(heading: string | null | undefined): boolean {
  return /^\s*chapter\s+(?:1|one)\b/i.test(heading ?? '');
}

export const REFINE_CHAPTER_ONE_NOTE = 'Refine with MAIA is open in Chapter 1 for now.';

/** Outside Chapter 1, in place of REFINE_INSTRUCTION: she says so plainly and keeps working in conversation. */
export const REFINE_ELSEWHERE_INSTRUCTION = 'REFINE WITH MAIA: walking through passages one at a time is open in Chapter 1 only for now. If the writer asks for it here, say so plainly in one sentence, and offer to look at passages here together in conversation instead. Do not list passages with walk markers.';

