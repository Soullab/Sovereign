/**
 * Team Library collections (pilot, MKA-10; founder rulings F-A and F-C, 2026-12-07).
 *
 * The founder declares a collection, names each contributor one person at a time, and alone
 * decides whether MAIA may read it. Collections are plural from day one; the pilot has one.
 * Collection membership grants CONTRIBUTION only. Reading the Team Library is unchanged:
 * the founder and admin_support read it all (ruling 2026-12-05).
 */
import { query, transaction } from '@/lib/db/postgres';

/** F-A: only people holding this admin role may be named contributors. */
export const CONTRIBUTOR_ROLE = 'admin_support';

export interface CollectionRow {
  id: string;
  name: string;
  maia_readable: boolean;
  maia_readable_set_by: string | null;
  maia_readable_set_at: string | null;
  /** B6: 'founder' (default) or 'team'. Founder-set only. */
  reader_scope: 'founder' | 'team';
  reader_scope_set_by: string | null;
  reader_scope_set_at: string | null;
  created_by: string;
  created_at: string;
  item_count: number;
  contributors: Array<{ member_id: string; name: string | null; added_at: string }>;
}

export async function listCollections(): Promise<CollectionRow[]> {
  const r = await query<CollectionRow>(
    `SELECT c.id, c.name, c.maia_readable, c.maia_readable_set_by, c.maia_readable_set_at,
            c.reader_scope, c.reader_scope_set_by, c.reader_scope_set_at, c.created_by, c.created_at,
            (SELECT COUNT(*)::int FROM team_library_collection_items i WHERE i.collection_id = c.id) AS item_count,
            COALESCE((
              SELECT json_agg(json_build_object('member_id', m.member_id, 'name', mem.name, 'added_at', m.added_at)
                              ORDER BY m.added_at)
                FROM team_library_collection_members m
                JOIN members mem ON mem.id = m.member_id
               WHERE m.collection_id = c.id
            ), '[]'::json) AS contributors
       FROM team_library_collections c
      ORDER BY c.created_at`,
  );
  return r.rows;
}

/** Collections this person may contribute into (empty for anyone not named). */
export async function contributableCollectionIds(memberId: string): Promise<string[]> {
  const r = await query<{ collection_id: string }>(
    `SELECT collection_id FROM team_library_collection_members WHERE member_id = $1 AND role = 'contributor'`,
    [memberId],
  );
  return r.rows.map((row) => row.collection_id);
}

export async function collectionExists(collectionId: string): Promise<boolean> {
  const r = await query(`SELECT 1 FROM team_library_collections WHERE id = $1`, [collectionId]);
  return (r.rowCount ?? 0) > 0;
}

export async function createCollection(name: string, founderId: string): Promise<{ id: string } | { error: 'name_taken' }> {
  return transaction(async (tx) => {
    const r = await tx.query<{ id: string }>(
      `INSERT INTO team_library_collections (name, created_by) VALUES ($1, $2)
       ON CONFLICT (name) DO NOTHING RETURNING id`,
      [name, founderId],
    );
    const id = r.rows[0]?.id;
    if (!id) return { error: 'name_taken' as const };
    await tx.query(
      `INSERT INTO team_library_events (source_id, member_id, action, detail) VALUES (NULL, $1, 'collection_create', $2)`,
      [founderId, JSON.stringify({ collection_id: id, name })],
    );
    return { id };
  });
}

export type ContributorOutcome = 'added' | 'already' | 'no_collection' | 'not_admin_support';

/** Name one person as a contributor. They must already hold admin_support (F-A). */
export async function addContributor(collectionId: string, memberId: string, founderId: string): Promise<ContributorOutcome> {
  return transaction(async (tx) => {
    const c = await tx.query(`SELECT 1 FROM team_library_collections WHERE id = $1 FOR UPDATE`, [collectionId]);
    if (!c.rowCount) return 'no_collection';
    const m = await tx.query<{ admin_role: string | null }>(`SELECT admin_role FROM members WHERE id = $1`, [memberId]);
    if (m.rows[0]?.admin_role !== CONTRIBUTOR_ROLE) return 'not_admin_support';
    const r = await tx.query(
      `INSERT INTO team_library_collection_members (collection_id, member_id, role, added_by)
       VALUES ($1, $2, 'contributor', $3) ON CONFLICT DO NOTHING`,
      [collectionId, memberId, founderId],
    );
    if (!r.rowCount) return 'already';
    await tx.query(
      `INSERT INTO team_library_events (source_id, member_id, action, detail) VALUES (NULL, $1, 'contributor_added', $2)`,
      [founderId, JSON.stringify({ collection_id: collectionId, contributor_id: memberId })],
    );
    return 'added';
  });
}

/** Removing a contributor ends contribution at once. What they contributed stays theirs to withdraw. */
export async function removeContributor(collectionId: string, memberId: string, founderId: string): Promise<boolean> {
  return transaction(async (tx) => {
    const r = await tx.query(
      `DELETE FROM team_library_collection_members WHERE collection_id = $1 AND member_id = $2`,
      [collectionId, memberId],
    );
    if (!r.rowCount) return false;
    await tx.query(
      `INSERT INTO team_library_events (source_id, member_id, action, detail) VALUES (NULL, $1, 'contributor_removed', $2)`,
      [founderId, JSON.stringify({ collection_id: collectionId, contributor_id: memberId })],
    );
    return true;
  });
}

/** F-C: the founder alone decides whether MAIA may read a collection. */
export async function setMaiaReadable(collectionId: string, readable: boolean, founderId: string): Promise<boolean> {
  return transaction(async (tx) => {
    const r = await tx.query(
      `UPDATE team_library_collections
          SET maia_readable = $2, maia_readable_set_by = $3, maia_readable_set_at = NOW()
        WHERE id = $1`,
      [collectionId, readable, founderId],
    );
    if (!r.rowCount) return false;
    await tx.query(
      `INSERT INTO team_library_events (source_id, member_id, action, detail) VALUES (NULL, $1, 'maia_readable_set', $2)`,
      [founderId, JSON.stringify({ collection_id: collectionId, maia_readable: readable })],
    );
    return true;
  });
}

/** B6: the founder alone decides whether team members' MAIA may read a collection. */
export async function setReaderScope(collectionId: string, scope: 'founder' | 'team', founderId: string): Promise<boolean> {
  return transaction(async (tx) => {
    const r = await tx.query(
      `UPDATE team_library_collections
          SET reader_scope = $2, reader_scope_set_by = $3, reader_scope_set_at = NOW()
        WHERE id = $1`,
      [collectionId, scope, founderId],
    );
    if (!r.rowCount) return false;
    await tx.query(
      `INSERT INTO team_library_events (source_id, member_id, action, detail) VALUES (NULL, $1, 'reader_scope_set', $2)`,
      [founderId, JSON.stringify({ collection_id: collectionId, reader_scope: scope })],
    );
    return true;
  });
}
