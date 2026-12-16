/**
 * Storage for MKT-CC-04 creative drafts (lib/marketing/drafts.ts), in the tables created by
 * database/migrations/20261205000006_marketing_drafts.sql.
 *
 * Every write runs in one transaction with the draft row locked (FOR UPDATE), records an
 * append-only event, and attributes the change to the authenticated member passed in by the
 * caller, never to anything in the request.
 *
 * Rules enforced here (the route only validates shapes):
 * - a revision must name the version it was based on; a stale one is refused;
 * - any change to text or details clears a publication authorization;
 * - a revision of approved work returns it to "drafting";
 * - "approved" cannot be set by the author of the current version, unless they are the founder;
 * - only the founder authorizes or withdraws publication, only for approved work, and only for
 *   the exact version they saw.
 *
 * Server-only. Never import from a client component.
 */
import { query, transaction, type TransactionClient } from '@/lib/db/postgres';
import type { AdminRole } from '@/lib/admin/adminAuth';
import type {
  DraftComment,
  DraftDetail,
  DraftEvent,
  DraftKind,
  DraftStatus,
  DraftSummary,
  DraftVersion,
} from '@/lib/marketing/drafts';

export type DraftActor = { memberId: string; role: AdminRole };

type Tx = TransactionClient;

type DraftRow = {
  id: string;
  title: string;
  kind: DraftKind;
  status: DraftStatus;
  roadmap_task_id: string | null;
  sources: string;
  current_version: number;
  created_by_name: string | null;
  updated_at: string;
  comment_count: string | number;
  publication_authorized_at: string | null;
  publication_channel: string | null;
  authorized_by_name: string | null;
};

const SUMMARY_SELECT = `
  SELECT d.id, d.title, d.kind, d.status, d.roadmap_task_id, d.sources, d.current_version,
         to_json(d.updated_at)#>>'{}' AS updated_at,
         cm.name AS created_by_name,
         to_json(d.publication_authorized_at)#>>'{}' AS publication_authorized_at,
         d.publication_channel,
         am.name AS authorized_by_name,
         (SELECT COUNT(*) FROM marketing_draft_comments c WHERE c.draft_id = d.id) AS comment_count
    FROM marketing_drafts d
    LEFT JOIN members cm ON cm.id = d.created_by
    LEFT JOIN members am ON am.id = d.publication_authorized_by`;

function clean(name: unknown): string | null {
  return typeof name === 'string' && name.trim() ? name.trim() : null;
}

function toSummary(r: DraftRow): DraftSummary {
  return {
    id: r.id,
    title: r.title,
    kind: r.kind,
    status: r.status,
    roadmapTaskId: r.roadmap_task_id,
    currentVersion: r.current_version,
    createdByName: clean(r.created_by_name),
    updatedAt: r.updated_at,
    commentCount: Number(r.comment_count) || 0,
    authorization:
      r.publication_authorized_at && r.publication_channel
        ? { byName: clean(r.authorized_by_name), at: r.publication_authorized_at, channel: r.publication_channel }
        : null,
  };
}

export async function listDrafts(): Promise<DraftSummary[]> {
  const r = await query<DraftRow>(`${SUMMARY_SELECT} ORDER BY d.updated_at DESC LIMIT 200`);
  return r.rows.map(toSummary);
}

export async function getDraft(id: string, viewer: DraftActor): Promise<DraftDetail | null> {
  const d = await query<DraftRow>(`${SUMMARY_SELECT} WHERE d.id = $1`, [id]);
  const row = d.rows[0];
  if (!row) return null;

  const [versions, comments, events, current] = await Promise.all([
    query<{ version: number; body: string; note: string; author_name: string | null; created_at: string }>(
      `SELECT v.version, v.body, v.note, m.name AS author_name, to_json(v.created_at)#>>'{}' AS created_at
         FROM marketing_draft_versions v LEFT JOIN members m ON m.id = v.author_id
        WHERE v.draft_id = $1 ORDER BY v.version DESC`,
      [id],
    ),
    query<{ version: number; body: string; author_name: string | null; created_at: string }>(
      `SELECT c.version, c.body, m.name AS author_name, to_json(c.created_at)#>>'{}' AS created_at
         FROM marketing_draft_comments c LEFT JOIN members m ON m.id = c.author_id
        WHERE c.draft_id = $1 ORDER BY c.created_at ASC`,
      [id],
    ),
    query<{ action: string; actor_name: string | null; actor_role: string; detail: Record<string, unknown>; created_at: string }>(
      `SELECT e.action, m.name AS actor_name, e.actor_role, e.detail, to_json(e.created_at)#>>'{}' AS created_at
         FROM marketing_draft_events e LEFT JOIN members m ON m.id = e.actor_id
        WHERE e.draft_id = $1 ORDER BY e.created_at DESC LIMIT 100`,
      [id],
    ),
    query<{ author_id: string }>(
      `SELECT v.author_id FROM marketing_draft_versions v
         JOIN marketing_drafts d ON d.id = v.draft_id AND v.version = d.current_version
        WHERE v.draft_id = $1`,
      [id],
    ),
  ]);

  return {
    ...toSummary(row),
    sources: row.sources,
    versions: versions.rows.map<DraftVersion>((v) => ({
      version: v.version, body: v.body, note: v.note, authorName: clean(v.author_name), createdAt: v.created_at,
    })),
    comments: comments.rows.map<DraftComment>((c) => ({
      version: c.version, body: c.body, authorName: clean(c.author_name), createdAt: c.created_at,
    })),
    events: events.rows.map<DraftEvent>((e) => ({
      action: e.action, actorName: clean(e.actor_name), actorRole: e.actor_role, detail: e.detail ?? {}, createdAt: e.created_at,
    })),
    currentVersionIsMine: current.rows[0]?.author_id === viewer.memberId,
  };
}

async function event(tx: Tx, draftId: string, action: string, actor: DraftActor, detail: Record<string, unknown> = {}) {
  await tx.query(
    `INSERT INTO marketing_draft_events (draft_id, action, actor_id, actor_role, detail) VALUES ($1, $2, $3, $4, $5)`,
    [draftId, action, actor.memberId, actor.role, JSON.stringify(detail)],
  );
}

type Locked = { id: string; status: DraftStatus; current_version: number; publication_channel: string | null };

async function lock(tx: Tx, id: string): Promise<Locked | null> {
  const r = await tx.query<Locked>(
    `SELECT id, status, current_version, publication_channel FROM marketing_drafts WHERE id = $1 FOR UPDATE`,
    [id],
  );
  return r.rows[0] ?? null;
}

/** Clears a publication authorization, if any, recording why. */
async function clearAuthorization(tx: Tx, row: Locked, actor: DraftActor, reason: string) {
  if (!row.publication_channel) return;
  await tx.query(
    `UPDATE marketing_drafts
        SET publication_authorized_by = NULL, publication_authorized_at = NULL, publication_channel = NULL
      WHERE id = $1`,
    [row.id],
  );
  await event(tx, row.id, 'authorization_cleared', actor, { reason, channel: row.publication_channel });
}

export type WriteResult =
  | { ok: true; id: string }
  | { ok: false; reason: 'not_found' | 'conflict' | 'self_approval' | 'not_approved' | 'founder_only' | 'not_authorized' };

export async function createDraft(
  actor: DraftActor,
  input: { title: string; kind: DraftKind; roadmapTaskId: string | null; sources: string; body: string },
): Promise<WriteResult> {
  return transaction(async (tx: Tx) => {
    const d = await tx.query<{ id: string }>(
      `INSERT INTO marketing_drafts (title, kind, roadmap_task_id, sources, created_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [input.title, input.kind, input.roadmapTaskId, input.sources, actor.memberId],
    );
    const id = d.rows[0].id;
    await tx.query(
      `INSERT INTO marketing_draft_versions (draft_id, version, body, note, author_id) VALUES ($1, 1, $2, '', $3)`,
      [id, input.body, actor.memberId],
    );
    await event(tx, id, 'created', actor, { kind: input.kind });
    return { ok: true as const, id };
  });
}

export async function reviseDraft(
  actor: DraftActor,
  input: { id: string; body: string; note: string; expectedVersion: number },
): Promise<WriteResult> {
  return transaction(async (tx: Tx) => {
    const row = await lock(tx, input.id);
    if (!row) return { ok: false as const, reason: 'not_found' as const };
    if (row.current_version !== input.expectedVersion) return { ok: false as const, reason: 'conflict' as const };

    await clearAuthorization(tx, row, actor, 'text revised');
    const next = row.current_version + 1;
    await tx.query(
      `INSERT INTO marketing_draft_versions (draft_id, version, body, note, author_id) VALUES ($1, $2, $3, $4, $5)`,
      [row.id, next, input.body, input.note, actor.memberId],
    );
    const newStatus: DraftStatus = row.status === 'approved' ? 'drafting' : row.status;
    await tx.query(
      `UPDATE marketing_drafts SET current_version = $2, status = $3, updated_at = NOW() WHERE id = $1`,
      [row.id, next, newStatus],
    );
    await event(tx, row.id, 'revised', actor, { version: next, ...(newStatus !== row.status ? { status: newStatus } : {}) });
    return { ok: true as const, id: row.id };
  });
}

export async function updateDraftDetails(
  actor: DraftActor,
  input: { id: string; title: string; kind: DraftKind; roadmapTaskId: string | null; sources: string; expectedVersion: number },
): Promise<WriteResult> {
  return transaction(async (tx: Tx) => {
    const row = await lock(tx, input.id);
    if (!row) return { ok: false as const, reason: 'not_found' as const };
    if (row.current_version !== input.expectedVersion) return { ok: false as const, reason: 'conflict' as const };

    await clearAuthorization(tx, row, actor, 'details changed');
    await tx.query(
      `UPDATE marketing_drafts SET title = $2, kind = $3, roadmap_task_id = $4, sources = $5, updated_at = NOW() WHERE id = $1`,
      [row.id, input.title, input.kind, input.roadmapTaskId, input.sources],
    );
    await event(tx, row.id, 'details', actor, {});
    return { ok: true as const, id: row.id };
  });
}

export async function commentOnDraft(actor: DraftActor, input: { id: string; body: string }): Promise<WriteResult> {
  return transaction(async (tx: Tx) => {
    const row = await lock(tx, input.id);
    if (!row) return { ok: false as const, reason: 'not_found' as const };
    await tx.query(
      `INSERT INTO marketing_draft_comments (draft_id, version, body, author_id) VALUES ($1, $2, $3, $4)`,
      [row.id, row.current_version, input.body, actor.memberId],
    );
    return { ok: true as const, id: row.id };
  });
}

export async function setDraftStatus(
  actor: DraftActor,
  input: { id: string; status: DraftStatus; expectedVersion: number },
): Promise<WriteResult> {
  return transaction(async (tx: Tx) => {
    const row = await lock(tx, input.id);
    if (!row) return { ok: false as const, reason: 'not_found' as const };
    if (row.current_version !== input.expectedVersion) return { ok: false as const, reason: 'conflict' as const };
    if (row.status === input.status) return { ok: true as const, id: row.id };

    if (input.status === 'approved' && actor.role !== 'founder') {
      const a = await tx.query<{ author_id: string }>(
        `SELECT author_id FROM marketing_draft_versions WHERE draft_id = $1 AND version = $2`,
        [row.id, row.current_version],
      );
      if (a.rows[0]?.author_id === actor.memberId) return { ok: false as const, reason: 'self_approval' as const };
    }

    // Authorization only stands on approved work.
    if (row.status === 'approved') await clearAuthorization(tx, row, actor, 'no longer approved');
    await tx.query(`UPDATE marketing_drafts SET status = $2, updated_at = NOW() WHERE id = $1`, [row.id, input.status]);
    await event(tx, row.id, 'status', actor, { from: row.status, to: input.status, version: row.current_version });
    return { ok: true as const, id: row.id };
  });
}

export async function authorizePublication(
  actor: DraftActor,
  input: { id: string; channel: string; expectedVersion: number },
): Promise<WriteResult> {
  if (actor.role !== 'founder') return { ok: false, reason: 'founder_only' };
  return transaction(async (tx: Tx) => {
    const row = await lock(tx, input.id);
    if (!row) return { ok: false as const, reason: 'not_found' as const };
    if (row.current_version !== input.expectedVersion) return { ok: false as const, reason: 'conflict' as const };
    if (row.status !== 'approved') return { ok: false as const, reason: 'not_approved' as const };
    await tx.query(
      `UPDATE marketing_drafts
          SET publication_authorized_by = $2, publication_authorized_at = NOW(), publication_channel = $3, updated_at = NOW()
        WHERE id = $1`,
      [row.id, actor.memberId, input.channel],
    );
    await event(tx, row.id, 'authorized', actor, { channel: input.channel, version: row.current_version });
    return { ok: true as const, id: row.id };
  });
}

export async function withdrawPublication(actor: DraftActor, input: { id: string }): Promise<WriteResult> {
  if (actor.role !== 'founder') return { ok: false, reason: 'founder_only' };
  return transaction(async (tx: Tx) => {
    const row = await lock(tx, input.id);
    if (!row) return { ok: false as const, reason: 'not_found' as const };
    if (!row.publication_channel) return { ok: false as const, reason: 'not_authorized' as const };
    await tx.query(
      `UPDATE marketing_drafts
          SET publication_authorized_by = NULL, publication_authorized_at = NULL, publication_channel = NULL, updated_at = NOW()
        WHERE id = $1`,
      [row.id],
    );
    await event(tx, row.id, 'authorization_withdrawn', actor, { channel: row.publication_channel });
    return { ok: true as const, id: row.id };
  });
}
