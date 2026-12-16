/**
 * Storage for the workspace Suggestions section, in the table created by
 * database/migrations/20261216000001_team_suggestions.sql.
 *
 * The author is always the authenticated member passed in by the caller, never anything in the
 * request. Only the founder sets a status (the route checks the role). Server-only.
 */
import { query } from '@/lib/db/postgres';

export const SUGGESTION_KINDS = ['function', 'change', 'addition', 'other'] as const;
export const SUGGESTION_STATUSES = ['open', 'noted', 'planned', 'not_now'] as const;
export const SUGGESTION_MAX_CHARS = 2000;
export const SUGGESTIONS_PER_HOUR = 20;

export type SuggestionKind = (typeof SUGGESTION_KINDS)[number];
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];

export type Suggestion = {
  id: string;
  author: string;
  kind: SuggestionKind;
  body: string;
  status: SuggestionStatus;
  createdAt: string;
};

export const SUGGESTION_LIMITS = { maxChars: SUGGESTION_MAX_CHARS, kinds: SUGGESTION_KINDS, statuses: SUGGESTION_STATUSES };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

type Row = {
  id: string;
  name: string | null;
  kind: SuggestionKind;
  body: string;
  status: SuggestionStatus;
  created_at: string | Date;
};

const SELECT = `
  SELECT s.id, m.name, s.kind, s.body, s.status, s.created_at
    FROM team_suggestions s
    JOIN members m ON m.id = s.member_id`;

function toSuggestion(r: Row): Suggestion {
  return {
    id: r.id,
    author: r.name?.trim() || 'A teammate',
    kind: r.kind,
    body: r.body,
    status: r.status,
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  };
}

export async function listSuggestions(): Promise<Suggestion[]> {
  const r = await query<Row>(`${SELECT} ORDER BY s.created_at DESC LIMIT 500`);
  return r.rows.map(toSuggestion);
}

/** Returns the new suggestion, or null when the member has already shared the hourly maximum. */
export async function createSuggestion(memberId: string, kind: SuggestionKind, body: string): Promise<Suggestion | null> {
  const recent = await query<{ n: number | string }>(
    `SELECT COUNT(*) AS n FROM team_suggestions WHERE member_id = $1 AND created_at > NOW() - INTERVAL '1 hour'`,
    [memberId],
  );
  if (Number(recent.rows[0]?.n ?? 0) >= SUGGESTIONS_PER_HOUR) return null;
  const ins = await query<{ id: string }>(
    `INSERT INTO team_suggestions (member_id, kind, body) VALUES ($1, $2, $3) RETURNING id`,
    [memberId, kind, body],
  );
  const r = await query<Row>(`${SELECT} WHERE s.id = $1`, [ins.rows[0].id]);
  return toSuggestion(r.rows[0]);
}

/** Returns the updated suggestion, or null when the id does not exist. */
export async function setSuggestionStatus(id: string, status: SuggestionStatus, founderId: string): Promise<Suggestion | null> {
  const upd = await query<{ id: string }>(
    `UPDATE team_suggestions SET status = $2, status_set_at = NOW(), status_set_by = $3 WHERE id = $1 RETURNING id`,
    [id, status, founderId],
  );
  if (upd.rows.length === 0) return null;
  const r = await query<Row>(`${SELECT} WHERE s.id = $1`, [id]);
  return toSuggestion(r.rows[0]);
}
