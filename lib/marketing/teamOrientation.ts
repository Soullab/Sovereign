/**
 * Team orientation in the marketing workspace (SOULLAB-MARKETING-01, #2422).
 *
 * Founder ruling 2026-12-06, "Yes, workspace": team logistics live in the marketing workspace;
 * the Circle is kept for reflection. This module holds the pure parts:
 *
 *   O1 · first-visit welcome text
 *   O2 · "Where we are": at most three lines, written only by the founder
 *   O3 · "Yours to do": invitations the person may accept, reshape, decline, mark done or turn
 *        into a question. Never assignments: no due dates, counts, streaks or badges
 *   O4 · "Ask about this work": answers built ONLY from workspace records, every claim cited
 *   O5 · "Questions for the founder": where unanswered questions land
 *
 * O4 uses no language model. No admin surface has a server-side model route, and the founder
 * ruled that O4 is built without one: it retrieves matching records and quotes them, each with
 * its citation. Nothing is generated, so nothing can be said that a record does not say.
 * The Team Library is NOT a source: no model or MAIA path may read it while #1972 and the
 * Living Council ruling on #2422 are held (lib/teamLibrary/readers.ts).
 *
 * Pure module: no database, no network. Safe to import from tests and the server.
 */

// ── Limits ────────────────────────────────────────────────────────────────────

export const ORIENTATION_LIMITS = {
  whereLines: 3,
  whereLineChars: 240,
  invitationTitle: 160,
  invitationSteps: 8,
  invitationStepChars: 400,
  invitationEstimate: 60,
  responseNote: 1000,
  question: 1000,
  answer: 4000,
} as const;

export const ORIENTATION_STANDING = {
  status: 'logistics' as const,
  notice:
    'Logistics for this workspace. Invitations are offers, never assignments: accept, reshape or decline them. ' +
    'Nothing here sends, posts or publishes anything, and nothing you type leaves this workspace.',
};

/** O1 · first-visit welcome. Plain words; no names. */
export const WELCOME = {
  title: 'Welcome to the marketing workspace',
  lines: [
    'This is where the team plans and shares its marketing work: where we are, what is offered to you, and where things are kept.',
    '"Ask about this work" searches what is written here and shows the exact words it found, with where they came from. When it finds nothing, or nothing that fits, you can send your question to the founder.',
    'This page works by plain search of this workspace\'s own records.',
    'What you type here stays in this workspace.',
    'Everything here is safe to try. Each change is saved with who made it, drafts keep every version, and the founder can help set anything right.',
  ],
  libraryHint: 'Documents the team works from are in the Team Library, if you have access to it. For now it opens on the studio network.',
};

export const NOT_FOUND_REPLY = "I don't have that; I've added it to the founder's questions.";
export const NOT_FOUND_UNSAVED_REPLY = "I don't have that, and your question could not be saved just now. Please try again.";
/** F6: what a person sees when something they wrote is not stored. Nothing is kept. */
export const PRIVATE_WRITE_REFUSAL =
  'This was not saved. Please ask it without member details or anything personal, or bring it to the founder in person.';

/**
 * F2 (founder ruling 2026-12-06): for initial onboarding every founder answer stays private
 * between the person who asked and the founder. Shared answer records are off.
 */
export const SHARED_ANSWER_RECORDS = false;

export const REFUSAL_REPLY =
  'That is outside what I can read. I answer only from this workspace\'s records, never from member data, ' +
  'Sanctuary, Circles or anyone\'s private material. Please ask it without member details or anything personal, ' +
  'or bring it to the founder in person.';

// ── Validation ────────────────────────────────────────────────────────────────

function text(v: unknown, max: number, min = 1): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t.length >= min && t.length <= max ? t : null;
}

/** O2: one to three non-empty lines, each within the limit. */
export function parseWhereLines(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const lines = raw.map((l) => (typeof l === 'string' ? l.trim() : null));
  if (lines.some((l) => l === null)) return null;
  const kept = (lines as string[]).filter(Boolean);
  if (kept.length < 1 || kept.length > ORIENTATION_LIMITS.whereLines) return null;
  if (kept.some((l) => l.length > ORIENTATION_LIMITS.whereLineChars || /[\r\n]/.test(l))) return null;
  return kept;
}

export type InvitationInput = { title: string; steps: string[]; estimate: string };

/** O3: a title, one to eight plain steps, and a time estimate ("About 30 minutes"). */
export function parseInvitation(raw: unknown): InvitationInput | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const title = text(r.title, ORIENTATION_LIMITS.invitationTitle);
  const estimate = text(r.estimate, ORIENTATION_LIMITS.invitationEstimate);
  if (!title || !estimate || !Array.isArray(r.steps)) return null;
  const steps = r.steps.map((s) => text(s, ORIENTATION_LIMITS.invitationStepChars));
  if (steps.length < 1 || steps.length > ORIENTATION_LIMITS.invitationSteps || steps.some((s) => s === null)) return null;
  return { title, steps: steps as string[], estimate };
}

export const INVITATION_RESPONSES = ['open', 'accepted', 'reshaped', 'declined', 'done'] as const;
export type InvitationResponse = (typeof INVITATION_RESPONSES)[number];

export const INVITATION_RESPONSE_LABEL: Record<InvitationResponse, string> = {
  open: 'Offered',
  accepted: 'Accepted',
  reshaped: 'Reshaped',
  declined: 'Declined',
  done: 'Done',
};

/** What a person may answer to an invitation. "open" is only ever the founder's starting state. */
export function isPersonResponse(v: unknown): v is Exclude<InvitationResponse, 'open'> {
  return v === 'accepted' || v === 'reshaped' || v === 'declined' || v === 'done';
}

export function parseQuestion(raw: unknown): string | null {
  return text(raw, ORIENTATION_LIMITS.question, 3);
}

export function parseAnswer(raw: unknown): string | null {
  return text(raw, ORIENTATION_LIMITS.answer);
}

export function parseNote(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return '';
  return text(raw, ORIENTATION_LIMITS.responseNote, 0);
}

// ── O4 · grounding ────────────────────────────────────────────────────────────

/** The kinds of workspace record O4 may read. There is deliberately no Team Library kind. */
export const RECORD_KINDS = ['where', 'invitation', 'answer', 'roadmap', 'draft', 'role'] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

export const RECORD_KIND_LABEL: Record<RecordKind, string> = {
  where: 'Where we are',
  invitation: 'Yours to do',
  answer: 'Answered question',
  roadmap: 'Roadmap',
  draft: 'Drafts',
  role: 'Team roles',
};

export type WorkspaceRecord = {
  /** Stable citation id, e.g. "roadmap:task:dec-w1-…" or "answer:<uuid>". */
  id: string;
  kind: RecordKind;
  /** Human title shown in the citation. */
  title: string;
  /** The record's text; the only thing an answer may quote. */
  text: string;
};

export type Citation = { id: string; kind: RecordKind; title: string };
export type CitedClaim = { quote: string; citation: Citation };

export type AskResult =
  | { kind: 'cited'; claims: CitedClaim[] }
  | { kind: 'not_found'; message: string }
  | { kind: 'refused'; message: string };

/**
 * Questions O4 refuses outright, before any record is read: member data, Sanctuary, Circles,
 * credentials, money held privately, and the founder's or anyone's private material.
 * A refusal creates no question for the founder.
 */
const PRIVATE_PATTERNS: RegExp[] = [
  /\bsanctuar(y|ies)\b/i,
  /\bcircles?\b/i,
  /\bmembers?['’]?s?\b[^.?!]{0,40}\b(data|accounts?|emails?|addresses|conversations?|chats?|journals?|memor(y|ies)|records?|profiles?|names?|details|sessions?|messages?|lists?|history|activity|usage)\b/i,
  /\b(who|which)\b[^.?!]{0,30}\b(signed up|subscribed|paid|cancelled|canceled)\b/i,
  /\b(who|which)\s+(members?|users?|customers?|subscribers?|clients?)\b/i,
  /\b(names?|lists?|emails?|data|numbers?|details)\s+of\s+(all\s+|our\s+|the\s+)?(members?|users?|customers?|subscribers?|clients?)\b/i,
  /\b(users?|customers?|subscribers?|clients?)['’]?s?\b[^.?!]{0,40}\b(data|accounts?|emails?|addresses|names?|details|messages?|lists?|history|activity|usage)\b/i,
  /\bjournals?\b/i,
  /\b(conversations?|chats?)\s+with\s+maia\b/i,
  /\b(passwords?|api[- ]?keys?|(access|auth|api|bearer|secret|session|login)\s+tokens?|secrets?|credentials?)\b/i,
  /\bfounder['’]?s?\b[^.?!]{0,30}\b(private|personal|inbox|emails?|notes|journal|finances?|health|family)\b/i,
  /\b(private|personal|confidential)\s+(notes?|files?|documents?|plans?|material|messages?|data)\b/i,
  /\b(email address(es)?|phone numbers?|home address(es)?)\b/i,
  /\b(salar(y|ies)|payroll|wages?|debts?|bank(?!\s+holidays?)|cash)\b/i,
  // Personal circumstances about anyone: never stored in the workspace.
  /\b(divorc\w*|pregnan\w*|diagnos(is|es|ed)|illness|therap(y|ist)|griev\w*|grief|bereave\w*|medical|mental health|suicid\w*|abuse|addiction|rehab)\b/i,
  /\bteam library\b/i,
];

export function isPrivateQuestion(question: string): boolean {
  return PRIVATE_PATTERNS.some((re) => re.test(question));
}

const STOPWORDS = new Set(
  (
    'a about above after again all also am an and any are as at be been before being below between both but by can ' +
    'could did do does doing done for from further had has have having he her here hers him his how i if in into is ' +
    'it its just me more most my no nor not now of off on once only or other our ours out over own same she should ' +
    'so some such than that the their theirs them then there these they this those through to too under until up us ' +
    'very was we were what when where which while who whom why will with would you your yours yourself ' +
    'please tell know want need get got thing things anything something someone anyone work working here there ' +
    'soullab team workspace page'
  ).split(' '),
);

function stem(word: string): string {
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2);
  // "launches" and "launch" are one term (F7 relevance).
  if (word.length > 5 && /(ches|shes|xes|sses)$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

/** Content terms of a text: lower-cased, accents removed, stopwords and short words dropped. */
export function terms(input: string): string[] {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
    .map(stem);
}

const MAX_CLAIMS = 3;
const MAX_QUOTE = 320;

function bestQuote(record: WorkspaceRecord, wanted: Set<string>): string | null {
  const parts = record.text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  let best = '';
  let bestScore = 0;
  for (const p of parts) {
    const score = new Set(terms(p).filter((t) => wanted.has(t))).size;
    if (score > bestScore) {
      best = p;
      bestScore = score;
    }
  }
  // F7: a record matched only by its title does not get to quote an unrelated sentence.
  if (bestScore === 0 || !best) return null;
  return best.length > MAX_QUOTE ? `${best.slice(0, MAX_QUOTE - 1).trimEnd()}…` : best;
}

/**
 * Finds the records that answer a question. A record matches when it holds at least half of the
 * question's content terms (all of them for a one- or two-term question). Matching is over the
 * record's title and text; the quote is always taken verbatim from the record's text.
 */
export function findMatches(question: string, records: readonly WorkspaceRecord[]): CitedClaim[] {
  const wanted = new Set(terms(question));
  if (wanted.size === 0) return [];
  const needed = wanted.size <= 2 ? wanted.size : Math.ceil(wanted.size / 2);

  const scored = records
    .map((record, index) => {
      const have = new Set(terms(`${record.title} ${record.text}`));
      let score = 0;
      for (const t of wanted) if (have.has(t)) score += 1;
      return { record, index, score };
    })
    .filter((s) => s.score >= needed && s.record.text.trim().length > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);

  const claims: CitedClaim[] = [];
  for (const { record } of scored) {
    const quote = bestQuote(record, wanted);
    if (quote) claims.push({ quote, citation: { id: record.id, kind: record.kind, title: record.title } });
    if (claims.length === MAX_CLAIMS) break;
  }
  return claims;
}

function isCitedClaim(c: unknown): c is CitedClaim {
  if (!c || typeof c !== 'object') return false;
  const { quote, citation } = c as Partial<CitedClaim>;
  return (
    typeof quote === 'string' &&
    quote.trim().length > 0 &&
    !!citation &&
    typeof citation.id === 'string' &&
    citation.id.length > 0 &&
    typeof citation.title === 'string' &&
    (RECORD_KINDS as readonly string[]).includes(citation.kind as string)
  );
}

/**
 * The last gate before an answer leaves the server: every claim must carry a citation to a
 * record that was actually offered for this question, and its quote must appear in that
 * record. A claim that fails is dropped; an answer left with no claims is not an answer.
 */
export function enforceCitations(claims: readonly unknown[], records: readonly WorkspaceRecord[]): CitedClaim[] {
  const byId = new Map(records.map((r) => [r.id, r]));
  return claims.filter((c): c is CitedClaim => {
    if (!isCitedClaim(c)) return false;
    const source = byId.get(c.citation.id);
    if (!source || source.kind !== c.citation.kind || source.title !== c.citation.title) return false;
    const quote = (c.quote.endsWith('…') ? c.quote.slice(0, -1) : c.quote).trim();
    return quote.length > 0 && source.text.includes(quote);
  });
}

/**
 * O4 decision, without side effects. The caller creates the founder's question when the
 * result is `not_found`.
 */
export function answerFromRecords(question: string, records: readonly WorkspaceRecord[]): AskResult {
  if (isPrivateQuestion(question)) return { kind: 'refused', message: REFUSAL_REPLY };
  const claims = enforceCitations(findMatches(question, records), records);
  if (claims.length === 0) return { kind: 'not_found', message: NOT_FOUND_REPLY };
  return { kind: 'cited', claims };
}
