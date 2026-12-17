/**
 * Team Library collections (pilot, MKA-10; founder rulings F-A and F-C, 2026-12-07).
 *
 * GET  → collections with their contributors. Founder and admin support. The founder also
 *        receives the people who could be named (current admin_support holders).
 * POST → founder only, one act per request:
 *        { action: 'create', name }
 *        { action: 'add_contributor' | 'remove_contributor', collectionId, memberId }
 *        { action: 'set_maia_readable', collectionId, readable }
 *        { action: 'set_reader_scope', collectionId, scope: 'founder' | 'team' }   (B6)
 *
 * Naming a contributor is a founder act, one person at a time (F3). It grants contribution
 * into that collection only; reading the Team Library is unchanged.
 */
import { NextRequest, NextResponse } from 'next/server';

import { query } from '@/lib/db/postgres';
import {
  addContributor, CONTRIBUTOR_ROLE, createCollection, listCollections, removeContributor, setMaiaReadable,
  setReaderScope,
} from '@/lib/teamLibrary/collections';
import { json, teamLibraryAccess, UUID } from '@/lib/teamLibrary/routeAuth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const who = await teamLibraryAccess(req, 'read');
  if (who instanceof NextResponse) return who;
  try {
    const collections = await listCollections();
    if (!who.isFounder) return json({ collections });
    const eligible = await query<{ id: string; name: string | null }>(
      `SELECT id, name FROM members WHERE admin_role = $1 ORDER BY name NULLS LAST, id`,
      [CONTRIBUTOR_ROLE],
    );
    return json({ collections, eligibleContributors: eligible.rows });
  } catch (error) {
    console.error('[team-library] collections list failed', error instanceof Error ? error.message : error);
    return json({ error: 'Could not list collections' }, 500);
  }
}

const CONTRIBUTOR_MESSAGES: Record<string, [number, string]> = {
  added: [200, 'Added.'],
  already: [200, 'Already a contributor.'],
  no_collection: [404, 'That collection does not exist.'],
  not_admin_support: [422, 'Only someone with admin support access can be named a contributor.'],
};

export async function POST(req: NextRequest) {
  const who = await teamLibraryAccess(req, 'founder');
  if (who instanceof NextResponse) return who;

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ error: 'Expected a JSON object' }, 400);
  }

  const collectionId = typeof body.collectionId === 'string' ? body.collectionId : '';
  const memberId = typeof body.memberId === 'string' ? body.memberId : '';

  try {
    switch (body.action) {
      case 'create': {
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        if (!name || name.length > 200) return json({ error: 'A collection needs a name of up to 200 characters.' }, 422);
        const r = await createCollection(name, who.memberId);
        return 'error' in r ? json({ error: 'A collection with that name already exists.' }, 409) : json({ id: r.id }, 201);
      }
      case 'add_contributor':
      case 'remove_contributor': {
        if (!UUID.test(collectionId) || !UUID.test(memberId)) return json({ error: 'Expected collectionId and memberId.' }, 422);
        if (body.action === 'remove_contributor') {
          const removed = await removeContributor(collectionId, memberId, who.memberId);
          return removed ? json({ status: 'removed' }) : json({ error: 'Not a contributor here.' }, 404);
        }
        const outcome = await addContributor(collectionId, memberId, who.memberId);
        const [status, message] = CONTRIBUTOR_MESSAGES[outcome];
        return json({ status: outcome, message }, status);
      }
      case 'set_maia_readable': {
        if (!UUID.test(collectionId) || typeof body.readable !== 'boolean') {
          return json({ error: 'Expected collectionId and readable (true or false).' }, 422);
        }
        const ok = await setMaiaReadable(collectionId, body.readable, who.memberId);
        return ok ? json({ status: 'set', readable: body.readable }) : json({ error: 'That collection does not exist.' }, 404);
      }
      case 'set_reader_scope': {
        if (!UUID.test(collectionId) || (body.scope !== 'founder' && body.scope !== 'team')) {
          return json({ error: "Expected collectionId and scope ('founder' or 'team')." }, 422);
        }
        const ok = await setReaderScope(collectionId, body.scope, who.memberId);
        return ok ? json({ status: 'set', scope: body.scope }) : json({ error: 'That collection does not exist.' }, 404);
      }
      default:
        return json({ error: 'Unknown action' }, 400);
    }
  } catch (error) {
    console.error('[team-library] collections change failed', error instanceof Error ? error.message : error);
    return json({ error: 'Could not change the collection' }, 500);
  }
}
