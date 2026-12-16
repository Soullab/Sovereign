/**
 * Storage for team orientation (lib/marketing/teamOrientation.ts), with no migration.
 *
 * Same pattern as the roadmap's shared progress and team roles:
 * - `ops_tasks` rows, `category = 'marketing'`, `metadata.source = 'team-orientation'`, with
 *   `metadata.kind` one of:
 *     'where'      (O2) one row; the founder's note, versioned, earlier versions kept in metadata
 *     'invitation' (O3) one row per invitation, addressed to one person
 *     'question'   (O5) one row per question for the founder
 * - rows are written as `todo` with no due date and are excluded from the founder's own task list
 *   (lib/founder/queries.ts);
 * - every write names the version it was based on (`updated_at` as text) under an advisory lock,
 *   and a stale version is refused;
 * - every change appends an `ops_activity_log` row naming who did what. The log records the
 *   action, not the text.
 *
 * Content lives only in the database (R0). Member ids never leave the server except in the
 * founder's own roster, which the founder needs to address an invitation.
 *
 * Server-only. Never import from a client component.
 */
import { query, transaction, type TransactionClient } from '@/lib/db/postgres';
import type { AdminRole } from '@/lib/admin/adminAuth';
import { MARKETING_WORKSPACE_ROLES } from '@/lib/admin/marketingWorkspaceRoles';
import { ROADMAP } from '@/lib/marketing/strategicRoadmap2027';
import { readRoadmapState } from '@/lib/marketing/roadmapState';
import { listDrafts } from '@/lib/marketing/draftsState';
import { DRAFT_KIND_LABEL, DRAFT_STATUS_LABEL } from '@/lib/marketing/drafts';
import { readTeamRoles } from '@/lib/marketing/teamRolesState';
import { TEAM_ROLE_FIELDS } from '@/lib/marketing/teamRoles';
import {
  INVITATION_RESPONSE_LABEL,
  SHARED_ANSWER_RECORDS,
  type InvitationInput,
  type InvitationResponse,
  type WorkspaceRecord,
} from '@/lib/marketing/teamOrientation';

export const ORIENTATION_SOURCE = 'team-orientation';
const PREVIOUS_KEPT = 20;

export type OrientationActor = { memberId: string; role: AdminRole };

const ROLE_LABEL: Record<string, string> = { founder: 'Founder', cto: 'CTO', operations: 'Operations', admin_support: 'Admin support' };

// ── Shapes sent to the browser ────────────────────────────────────────────────

export type WhereNote = {
  lines: string[];
  revision: number;
  changedAt: string;
  version: string;
  previous: Array<{ lines: string[]; revision: number; changedAt: string }>;
};

export type Invitation = {
  id: string;
  title: string;
  steps: string[];
  estimate: string;
  response: InvitationResponse;
  responseNote: string;
  /** Display name of the person it is addressed to; shown to the founder only. */
  addressedToName?: string | null;
  mine: boolean;
  changedAt: string;
  version: string;
};

export type FounderQuestion = {
  id: string;
  text: string;
  origin: 'ask' | 'invitation' | 'direct';
  invitationTitle: string | null;
  answer: string | null;
  answeredAt: string | null;
  savedAsRecord: boolean;
  mine: boolean;
  /** Display name of the asker; shown to the founder only. */
  askedByName?: string | null;
  askedAt: string;
  version: string;
};

export type RosterEntry = { memberId: string; name: string; role: string };

// ── Rows ──────────────────────────────────────────────────────────────────────

type Meta = Record<string, unknown> & { kind?: string };
type Row = { id: string; metadata: Meta | null; version: string; changed_at: string; created_at: string; person_name?: string | null };

const COLS = `t.id, t.metadata, t.updated_at::text AS version, to_json(t.updated_at)#>>'{}' AS changed_at, to_json(t.created_at)#>>'{}' AS created_at`;

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}
function strs(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}
function name(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function toWhere(row: Row): WhereNote {
  const m = row.metadata ?? {};
  const previous = Array.isArray(m.previous) ? (m.previous as Array<Record<string, unknown>>) : [];
  return {
    lines: strs(m.lines),
    revision: typeof m.revision === 'number' ? m.revision : 1,
    changedAt: row.changed_at,
    version: row.version,
    previous: previous.map((p) => ({ lines: strs(p.lines), revision: Number(p.revision) || 0, changedAt: str(p.changedAt) })),
  };
}

const RESPONSES = new Set(Object.keys(INVITATION_RESPONSE_LABEL));

function toInvitation(row: Row, viewer: OrientationActor): Invitation {
  const m = row.metadata ?? {};
  const response = RESPONSES.has(str(m.response)) ? (m.response as InvitationResponse) : 'open';
  const inv: Invitation = {
    id: row.id,
    title: str(m.title),
    steps: strs(m.steps),
    estimate: str(m.estimate),
    response,
    responseNote: str(m.responseNote),
    mine: m.addressedTo === viewer.memberId,
    changedAt: row.changed_at,
    version: row.version,
  };
  if (viewer.role === 'founder') inv.addressedToName = name(row.person_name);
  return inv;
}

function toQuestion(row: Row, viewer: OrientationActor): FounderQuestion {
  const m = row.metadata ?? {};
  const origin = m.origin === 'invitation' || m.origin === 'direct' ? m.origin : 'ask';
  const q: FounderQuestion = {
    id: row.id,
    text: str(m.text),
    origin,
    invitationTitle: name(m.invitationTitle),
    answer: name(m.answer),
    answeredAt: name(m.answeredAt),
    savedAsRecord: m.savedAsRecord === true,
    mine: m.askedBy === viewer.memberId,
    askedAt: row.created_at,
    version: row.version,
  };
  if (viewer.role === 'founder') q.askedByName = name(row.person_name);
  return q;
}

async function log(tx: TransactionClient, id: string, action: string, actor: OrientationActor, kind: string, extra: Record<string, unknown> = {}) {
  await tx.query(`INSERT INTO ops_activity_log (entity_type, entity_id, action, details) VALUES ('task', $1, $2, $3)`, [
    id,
    action,
    JSON.stringify({ source: ORIENTATION_SOURCE, kind, memberId: actor.memberId, role: actor.role, ...extra }),
  ]);
}

async function insertRow(tx: TransactionClient, title: string, actor: OrientationActor, metadata: Meta): Promise<Row> {
  const r = await tx.query<Row>(
    `INSERT INTO ops_tasks AS t (title, status, priority, category, owner, created_by, metadata)
     VALUES ($1, 'todo', 'normal', 'marketing', $2, $2, $3)
     RETURNING ${COLS}`,
    [title, actor.role, JSON.stringify({ ...metadata, source: ORIENTATION_SOURCE, lastChangedBy: { memberId: actor.memberId, role: actor.role } })],
  );
  return r.rows[0];
}

async function updateRow(tx: TransactionClient, id: string, actor: OrientationActor, metadata: Meta): Promise<Row> {
  const r = await tx.query<Row>(
    `UPDATE ops_tasks AS t
        SET metadata = $2, owner = $3
      WHERE t.id = $1
      RETURNING ${COLS}`,
    [id, JSON.stringify({ ...metadata, source: ORIENTATION_SOURCE, lastChangedBy: { memberId: actor.memberId, role: actor.role } }), actor.role],
  );
  return r.rows[0];
}

async function lockAndRead(tx: TransactionClient, kind: string, id: string | null): Promise<Row | undefined> {
  await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`${ORIENTATION_SOURCE}:${kind}:${id ?? 'single'}`]);
  const r = await tx.query<Row>(
    `SELECT ${COLS}
       FROM ops_tasks t
      WHERE t.category = 'marketing'
        AND t.metadata->>'source' = $1
        AND t.metadata->>'kind' = $2
        ${id ? 'AND t.id::text = $3' : ''}
        AND t.deleted_at IS NULL
      ORDER BY t.created_at ASC
      LIMIT 1
      FOR UPDATE OF t`,
    id ? [ORIENTATION_SOURCE, kind, id] : [ORIENTATION_SOURCE, kind],
  );
  return r.rows[0];
}

// ── Reading ───────────────────────────────────────────────────────────────────

export type OrientationState = {
  where: WhereNote | null;
  invitations: Invitation[];
  questions: FounderQuestion[];
};

/**
 * What one person sees: the note; invitations addressed to them (the founder sees all);
 * their own questions (the founder sees the whole queue).
 */
export async function readOrientation(viewer: OrientationActor): Promise<OrientationState> {
  const r = await query<Row>(
    `SELECT ${COLS}, m.name AS person_name
       FROM ops_tasks t
       LEFT JOIN members m
         ON m.id::text = COALESCE(t.metadata->>'addressedTo', t.metadata->>'askedBy')
      WHERE t.category = 'marketing'
        AND t.metadata->>'source' = $1
        AND t.deleted_at IS NULL
      ORDER BY t.created_at ASC`,
    [ORIENTATION_SOURCE],
  );
  const founder = viewer.role === 'founder';
  const state: OrientationState = { where: null, invitations: [], questions: [] };
  for (const row of r.rows) {
    const kind = row.metadata?.kind;
    if (kind === 'where' && !state.where) state.where = toWhere(row);
    else if (kind === 'invitation' && (founder || row.metadata?.addressedTo === viewer.memberId)) {
      state.invitations.push(toInvitation(row, viewer));
    } else if (kind === 'question' && (founder || row.metadata?.askedBy === viewer.memberId)) {
      state.questions.push(toQuestion(row, viewer));
    }
  }
  return state;
}

/** The founder's roster for addressing an invitation: people who hold a marketing workspace role. */
export async function readRoster(): Promise<RosterEntry[]> {
  const r = await query<{ id: string; name: string | null; admin_role: string }>(
    `SELECT id::text AS id, name, admin_role FROM members WHERE admin_role = ANY($1::text[]) ORDER BY name NULLS LAST`,
    [MARKETING_WORKSPACE_ROLES],
  );
  return r.rows.map((m) => ({ memberId: m.id, name: name(m.name) ?? ROLE_LABEL[m.admin_role] ?? m.admin_role, role: m.admin_role }));
}

// ── Writing ───────────────────────────────────────────────────────────────────

export type WriteResult<T> = { ok: true; value: T } | { ok: false; reason: 'conflict' | 'not_found' | 'not_yours' | 'not_addressee' };

/** O2. The route admits only the founder. */
export async function saveWhere(lines: string[], expectedVersion: string | null, actor: OrientationActor): Promise<WriteResult<WhereNote>> {
  return transaction(async (tx) => {
    const row = await lockAndRead(tx, 'where', null);
    if ((row?.version ?? null) !== expectedVersion) return { ok: false as const, reason: 'conflict' as const };
    let saved: Row;
    if (row) {
      const before = toWhere(row);
      const previous = [{ lines: before.lines, revision: before.revision, changedAt: before.changedAt }, ...before.previous].slice(0, PREVIOUS_KEPT);
      saved = await updateRow(tx, row.id, actor, { kind: 'where', lines, revision: before.revision + 1, previous });
    } else {
      saved = await insertRow(tx, 'Team orientation: where we are', actor, { kind: 'where', lines, revision: 1, previous: [] });
    }
    await log(tx, saved.id, row ? 'updated' : 'created', actor, 'where', { revision: toWhere(saved).revision });
    return { ok: true as const, value: toWhere(saved) };
  });
}

/** O3. The route admits only the founder. The addressee must hold a marketing workspace role. */
export async function createInvitation(input: InvitationInput, addressedTo: string, actor: OrientationActor): Promise<WriteResult<Invitation>> {
  return transaction(async (tx) => {
    const who = await tx.query<{ id: string }>(
      `SELECT id::text AS id FROM members WHERE id::text = $1 AND admin_role = ANY($2::text[])`,
      [addressedTo, MARKETING_WORKSPACE_ROLES],
    );
    if (!who.rows[0]) return { ok: false as const, reason: 'not_addressee' as const };
    const saved = await insertRow(tx, 'Team orientation: invitation', actor, {
      kind: 'invitation',
      addressedTo,
      title: input.title,
      steps: input.steps,
      estimate: input.estimate,
      response: 'open',
      responseNote: '',
    });
    await log(tx, saved.id, 'created', actor, 'invitation');
    return { ok: true as const, value: toInvitation(saved, actor) };
  });
}

/** O3. Only the person it is addressed to answers an invitation. */
export async function respondToInvitation(
  id: string,
  response: Exclude<InvitationResponse, 'open'>,
  note: string,
  expectedVersion: string,
  actor: OrientationActor,
): Promise<WriteResult<Invitation>> {
  return transaction(async (tx) => {
    const row = await lockAndRead(tx, 'invitation', id);
    if (!row) return { ok: false as const, reason: 'not_found' as const };
    if (row.metadata?.addressedTo !== actor.memberId) return { ok: false as const, reason: 'not_yours' as const };
    if (row.version !== expectedVersion) return { ok: false as const, reason: 'conflict' as const };
    const saved = await updateRow(tx, row.id, actor, { ...(row.metadata ?? {}), kind: 'invitation', response, responseNote: note });
    await log(tx, saved.id, 'responded', actor, 'invitation', { response });
    return { ok: true as const, value: toInvitation(saved, actor) };
  });
}

/**
 * O5. A question for the founder: from O4 when no record answers, from an invitation the person
 * turns into a question, or asked directly.
 */
export async function createQuestion(
  text: string,
  origin: 'ask' | 'invitation' | 'direct',
  actor: OrientationActor,
  invitationId?: string,
): Promise<WriteResult<FounderQuestion>> {
  return transaction(async (tx) => {
    let invitationTitle: string | null = null;
    if (invitationId) {
      const inv = await lockAndRead(tx, 'invitation', invitationId);
      if (!inv) return { ok: false as const, reason: 'not_found' as const };
      if (inv.metadata?.addressedTo !== actor.memberId) return { ok: false as const, reason: 'not_yours' as const };
      invitationTitle = str(inv.metadata?.title) || null;
    }
    // The same person asking the same thing again, still unanswered, is the same question:
    // a repeat never fills the founder's queue twice.
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`${ORIENTATION_SOURCE}:question:${actor.memberId}`]);
    const same = await tx.query<Row>(
      `SELECT ${COLS}
         FROM ops_tasks t
        WHERE t.category = 'marketing'
          AND t.metadata->>'source' = $1
          AND t.metadata->>'kind' = 'question'
          AND t.metadata->>'askedBy' = $2
          AND lower(btrim(t.metadata->>'text')) = lower(btrim($3))
          AND t.metadata->>'answer' IS NULL
          AND t.deleted_at IS NULL
        LIMIT 1`,
      [ORIENTATION_SOURCE, actor.memberId, text],
    );
    if (same.rows[0]) return { ok: true as const, value: toQuestion(same.rows[0], actor) };
    const saved = await insertRow(tx, 'Team orientation: question', actor, {
      kind: 'question',
      askedBy: actor.memberId,
      text,
      origin,
      ...(invitationId ? { invitationId, invitationTitle } : {}),
      answer: null,
      answeredAt: null,
      savedAsRecord: false,
    });
    await log(tx, saved.id, 'created', actor, 'question', { origin });
    return { ok: true as const, value: toQuestion(saved, actor) };
  });
}

/** O5. The route admits only the founder. `saveAsRecord` makes the answer a record O4 can cite. */
export async function answerQuestion(
  id: string,
  answer: string,
  saveAsRecord: boolean,
  expectedVersion: string,
  actor: OrientationActor,
): Promise<WriteResult<FounderQuestion>> {
  return transaction(async (tx) => {
    const row = await lockAndRead(tx, 'question', id);
    if (!row) return { ok: false as const, reason: 'not_found' as const };
    if (row.version !== expectedVersion) return { ok: false as const, reason: 'conflict' as const };
    const saved = await updateRow(tx, row.id, actor, {
      ...(row.metadata ?? {}),
      kind: 'question',
      answer,
      answeredAt: new Date().toISOString(),
      savedAsRecord: saveAsRecord,
    });
    await log(tx, saved.id, 'answered', actor, 'question', { savedAsRecord: saveAsRecord });
    return { ok: true as const, value: toQuestion(saved, actor) };
  });
}

// ── O4 · the records a person may be answered from ────────────────────────────

/**
 * Every workspace record this viewer may read, and nothing else:
 * the "Where we are" note; invitations addressed to them (all, for the founder); answers the
 * founder saved as records; the roadmap with its shared progress; draft titles and standing
 * (never their bodies); and team roles as each person wrote them.
 *
 * No Team Library, member, Sanctuary, Circle, income or founder-ops data is read here.
 */
export async function collectWorkspaceRecords(viewer: OrientationActor): Promise<WorkspaceRecord[]> {
  const records: WorkspaceRecord[] = [];

  const [orientation, progress, drafts, roles] = await Promise.all([
    readOrientation(viewer),
    readRoadmapState(),
    listDrafts(),
    readTeamRoles(viewer.memberId),
  ]);

  if (orientation.where && orientation.where.lines.length) {
    records.push({ id: 'where:current', kind: 'where', title: 'Where we are', text: orientation.where.lines.join('\n') });
  }
  for (const inv of orientation.invitations) {
    records.push({
      id: `invitation:${inv.id}`,
      kind: 'invitation',
      title: inv.title,
      text: [inv.title, ...inv.steps, `Time: ${inv.estimate}.`, `Standing: ${INVITATION_RESPONSE_LABEL[inv.response]}.`].join('\n'),
    });
  }

  // Answers saved as records are read across the whole queue, not just the viewer's own questions.
  // F2: while shared answer records are off, none is read, whatever an older row says.
  const saved = !SHARED_ANSWER_RECORDS ? { rows: [] as Row[] } : await query<Row>(
    `SELECT ${COLS}
       FROM ops_tasks t
      WHERE t.category = 'marketing'
        AND t.metadata->>'source' = $1
        AND t.metadata->>'kind' = 'question'
        AND (t.metadata->>'savedAsRecord')::boolean IS TRUE
        AND t.deleted_at IS NULL
      ORDER BY t.created_at ASC`,
    [ORIENTATION_SOURCE],
  );
  for (const row of saved.rows) {
    const q = str(row.metadata?.text);
    const a = str(row.metadata?.answer);
    // The quote is always the founder's answer; the question is only the citation's title.
    if (q && a) records.push({ id: `answer:${row.id}`, kind: 'answer', title: q, text: a });
  }

  records.push({ id: 'roadmap:strategy', kind: 'roadmap', title: ROADMAP.title, text: `${ROADMAP.strategy}\n${ROADMAP.period}.` });
  for (const p of ROADMAP.phases) {
    records.push({ id: `roadmap:phase:${p.id}`, kind: 'roadmap', title: `Phase ${p.id} · ${p.name}`, text: `${p.name}, ${p.period}: ${p.objective}.` });
  }
  for (const w of ROADMAP.workstreams) {
    records.push({ id: `roadmap:workstream:${w.n}`, kind: 'roadmap', title: `Workstream ${w.n} · ${w.name}`, text: `${w.name}: ${w.scope}` });
  }
  for (const month of ROADMAP.plan) {
    for (const week of month.weeks) {
      for (const task of week.tasks) {
        const done = progress.tasks[task.id]?.done === true;
        records.push({
          id: `roadmap:task:${task.id}`,
          kind: 'roadmap',
          title: `${month.label} · ${week.title}`,
          text: `${task.text}. ${done ? 'Marked done on the shared board.' : 'Not marked done on the shared board.'}`,
        });
      }
    }
  }
  for (const studio of ROADMAP.studios) {
    const status = progress.studios[studio.id]?.status ?? 'unassessed';
    records.push({ id: `roadmap:studio:${studio.id}`, kind: 'roadmap', title: `Studio · ${studio.name}`, text: `${studio.name}: planning status ${status}.` });
  }

  for (const d of drafts) {
    records.push({
      id: `draft:${d.id}`,
      kind: 'draft',
      title: d.title,
      text: `${d.title}. ${DRAFT_KIND_LABEL[d.kind] ?? d.kind}, ${DRAFT_STATUS_LABEL[d.status] ?? d.status}, version ${d.currentVersion}.`,
    });
  }

  roles.forEach((entry, i) => {
    const who = entry.name ?? (entry.role ? ROLE_LABEL[entry.role] ?? entry.role : 'A team member');
    const text = TEAM_ROLE_FIELDS.map((f) => (entry.answers[f.id] ? `${f.label} ${entry.answers[f.id]}` : ''))
      .filter(Boolean)
      .join('\n');
    if (text) records.push({ id: `role:${i + 1}`, kind: 'role', title: `${who}'s role`, text });
  });

  return records;
}
