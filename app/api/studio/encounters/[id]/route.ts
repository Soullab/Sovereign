export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import db, { transaction, type TransactionClient } from '@/lib/db/postgres';
import { getCurrentPractitioner } from '@/lib/auth/getCurrentPractitioner';
import { randomUUID } from 'crypto';
import {
  decryptTranscriptRow,
  decryptTurnRows,
  decryptMomentRow,
  decryptReflectionRow,
} from '@/lib/security/phiAccessors/encounterTranscripts';

type Params = { params: Promise<{ id: string }> };

async function resolveEncounter(encounterId: string, practitionerId: string) {
  const result = await db.query(
    `SELECT * FROM encounters WHERE id = $1 AND practitioner_id = $2`,
    [encounterId, practitionerId]
  );
  return result.rows[0] ?? null;
}

type IncomingParticipant = {
  id?: unknown;
  person_id?: string | null;
  display_name?: string;
  role?: string;
  member_id?: string | null;
};

type ParticipantRow = {
  id: string;
  person_id: string | null;
  display_name: string;
  role: string;
  member_id: string | null;
};

class ParticipantRemovalRefused extends Error {
  constructor(public participantIds: string[]) {
    super('participant_has_consent_record');
  }
}

/**
 * Bring an encounter's participant list to `incoming` WITHOUT replacing rows
 * that are already there (fix unit F4, 2026-12-05).
 *
 * Before this fix the list was deleted and re-inserted on every PATCH. A
 * participant's consent events, stop bindings and media streams hang off the
 * participant row with ON DELETE CASCADE, so re-sending an unchanged list
 * silently destroyed every participant's consent and stop record.
 *
 * Now:
 *  - an incoming entry that matches an existing row keeps that row, id intact.
 *    Match is by `id` when the caller sends one, otherwise by the exact
 *    (person_id, member_id, display_name, role) tuple;
 *  - an id-matched row may have its display_name and role updated. Its
 *    person_id and member_id are never rebound: who a participant IS does not
 *    change under a consent record;
 *  - unmatched incoming entries are inserted;
 *  - unmatched existing rows are removed, UNLESS any of them has a consent
 *    event, a stop binding or a media stream. Then nothing at all is changed
 *    and the caller gets a 409. A consent record is withdrawn by its owner,
 *    never erased by the host editing a list.
 */
async function applyParticipantDiff(
  tx: TransactionClient,
  encounterId: string,
  incoming: IncomingParticipant[]
): Promise<void> {
  const existingRes = await tx.query<ParticipantRow>(
    `SELECT id, person_id, display_name, role, member_id
       FROM encounter_participants
      WHERE encounter_id = $1
      ORDER BY created_at, id
      FOR UPDATE`,
    [encounterId]
  );
  const unmatched = new Map(existingRes.rows.map((r) => [r.id, r]));

  const toInsert: Required<Omit<IncomingParticipant, 'id'>>[] = [];
  const toUpdate: { id: string; display_name: string; role: string }[] = [];

  for (const raw of incoming) {
    const p: IncomingParticipant = raw && typeof raw === 'object' ? raw : {};
    const want = {
      person_id: p.person_id ?? null,
      display_name: p.display_name ?? 'Unknown',
      role: p.role ?? 'client',
      member_id: p.member_id ?? null,
    };

    if (typeof p.id === 'string' && unmatched.has(p.id)) {
      const row = unmatched.get(p.id)!;
      unmatched.delete(p.id);
      // For a row matched by id, a field the caller left out means "keep it":
      // the defaults above are for NEW participants only. Otherwise `{ id }`
      // alone would rename the row to 'Unknown' and reset its role to 'client'.
      const display_name = typeof p.display_name === 'string' ? p.display_name : row.display_name;
      const role = typeof p.role === 'string' ? p.role : row.role;
      if (row.display_name !== display_name || row.role !== role) {
        toUpdate.push({ id: row.id, display_name, role });
      }
      continue;
    }

    const same = [...unmatched.values()].find(
      (r) =>
        r.person_id === want.person_id &&
        r.member_id === want.member_id &&
        r.display_name === want.display_name &&
        r.role === want.role
    );
    if (same) {
      unmatched.delete(same.id);
      continue;
    }
    toInsert.push(want);
  }

  const toRemove = [...unmatched.keys()];
  if (toRemove.length > 0) {
    const held = await tx.query<{ id: string }>(
      `SELECT p.id
         FROM encounter_participants p
        WHERE p.encounter_id = $1
          AND p.id = ANY($2::uuid[])
          AND (
            EXISTS (SELECT 1 FROM encounter_consent_events e WHERE e.participant_id = p.id)
            OR EXISTS (SELECT 1 FROM encounter_room_stop_bindings b WHERE b.participant_id = p.id)
            OR EXISTS (SELECT 1 FROM encounter_media_streams s WHERE s.participant_id = p.id)
          )`,
      [encounterId, toRemove]
    );
    if (held.rows.length > 0) {
      throw new ParticipantRemovalRefused(held.rows.map((r) => r.id));
    }
    await tx.query(
      `DELETE FROM encounter_participants WHERE encounter_id = $1 AND id = ANY($2::uuid[])`,
      [encounterId, toRemove]
    );
  }

  for (const u of toUpdate) {
    await tx.query(
      `UPDATE encounter_participants SET display_name = $1, role = $2 WHERE id = $3 AND encounter_id = $4`,
      [u.display_name, u.role, u.id, encounterId]
    );
  }
  for (const p of toInsert) {
    await tx.query(
      `INSERT INTO encounter_participants (id, encounter_id, person_id, display_name, role, member_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [randomUUID(), encounterId, p.person_id, p.display_name, p.role, p.member_id]
    );
  }
}

export async function GET(request: NextRequest, { params }: Params) {
  try {
    const identity = await getCurrentPractitioner(request);
    if (!identity) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const { practitionerId } = identity;
    const { id } = await params;

    const encounter = await resolveEncounter(id, practitionerId);
    if (!encounter) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    // A meeting under participant review (#1895, Stage 1b) belongs to its participants. Owning
    // the Encounter does not open its record: it is read on the meeting page, by participants.
    if (encounter.review_mode === 'participants') {
      const participantsRes = await db.query(
        `SELECT id, display_name, role FROM encounter_participants WHERE encounter_id = $1 ORDER BY created_at`,
        [id],
      );
      return NextResponse.json({
        encounter,
        participants: participantsRes.rows,
        transcript: null,
        turns: [],
        moments: [],
        reflections: [],
        meetingReview: true,
      });
    }

    const [participantsRes, transcriptRes, momentsRes, reflectionsRes] = await Promise.all([
      db.query(`SELECT * FROM encounter_participants WHERE encounter_id = $1 ORDER BY created_at`, [id]),
      db.query(`SELECT * FROM encounter_transcripts WHERE encounter_id = $1`, [id]),
      db.query(`SELECT * FROM encounter_moments WHERE encounter_id = $1 ORDER BY start_ms, created_at`, [id]),
      db.query(`SELECT * FROM encounter_reflections WHERE encounter_id = $1 ORDER BY created_at`, [id]),
    ]);

    let transcript = null;
    let turns: unknown[] = [];
    if (transcriptRes.rows[0]) {
      transcript = decryptTranscriptRow(transcriptRes.rows[0], id);
      const turnsRes = await db.query(
        `SELECT * FROM transcript_turns WHERE transcript_id = $1 ORDER BY turn_index`,
        [transcriptRes.rows[0].id]
      );
      turns = decryptTurnRows(turnsRes.rows, id);
    }

    return NextResponse.json({
      encounter,
      participants: participantsRes.rows,
      transcript,
      turns,
      moments: momentsRes.rows.map((m) => decryptMomentRow(m, id)),
      reflections: reflectionsRes.rows.map((r) => decryptReflectionRow(r, id)),
    });
  } catch (error) {
    console.error('[Encounter] GET error:', error);
    return NextResponse.json({ error: 'Failed to load encounter' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const identity = await getCurrentPractitioner(request);
    if (!identity) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const { practitionerId } = identity;
    const { id } = await params;

    const encounter = await resolveEncounter(id, practitionerId);
    if (!encounter) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const body = await request.json();
    const { title, status, participants } = body;

    const updates: string[] = [];
    const values: unknown[] = [];

    if (title !== undefined) {
      values.push(title);
      updates.push(`title = $${values.length}`);
    }
    if (status !== undefined) {
      values.push(status);
      updates.push(`status = $${values.length}`);
    }

    // One transaction: a refused participant change leaves title and status
    // untouched too, so the caller never gets a half-applied request.
    try {
      await transaction(async (tx) => {
        if (updates.length > 0) {
          const v = [...values, id];
          await tx.query(
            `UPDATE encounters SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${v.length}`,
            v
          );
        }
        if (Array.isArray(participants)) {
          await applyParticipantDiff(tx, id, participants);
        }
      });
    } catch (error) {
      if (error instanceof ParticipantRemovalRefused) {
        return NextResponse.json(
          {
            error:
              'A participant who has recorded a consent or stop decision cannot be removed from this encounter.',
            code: 'participant_has_consent_record',
            participantIds: error.participantIds,
          },
          { status: 409 }
        );
      }
      throw error;
    }

    const updated = await db.query(`SELECT * FROM encounters WHERE id = $1`, [id]);
    return NextResponse.json({ encounter: updated.rows[0] });
  } catch (error) {
    console.error('[Encounter] PATCH error:', error);
    return NextResponse.json({ error: 'Failed to update encounter' }, { status: 500 });
  }
}
