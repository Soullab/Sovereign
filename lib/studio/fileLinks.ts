/**
 * Studio files: what a file may be linked to, and how its name is sent back.
 *
 * A file may be linked only to a person in the uploader's active Co-Lab, or to an encounter
 * the uploading practitioner holds in that Co-Lab (the same ownership rules the people and
 * encounter routes use). The download filename is encoded so a stored name can never change
 * the shape of the response header.
 */
import db from '@/lib/db/postgres';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

export async function personInTeam(personId: string, teamId: string): Promise<boolean> {
  if (!isUuid(personId) || !isUuid(teamId)) return false;
  const r = await db.query(`SELECT 1 FROM studio_people WHERE id = $1 AND team_id = $2`, [personId, teamId]);
  return r.rows.length > 0;
}

export async function encounterInTeam(
  encounterId: string,
  practitionerId: string,
  teamId: string,
): Promise<boolean> {
  if (!isUuid(encounterId) || !isUuid(teamId)) return false;
  const r = await db.query(
    `SELECT 1 FROM encounters WHERE id = $1 AND practitioner_id = $2 AND team_id = $3`,
    [encounterId, practitionerId, teamId],
  );
  return r.rows.length > 0;
}

/** `attachment` Content-Disposition with an ASCII fallback and an RFC 5987 UTF-8 name. */
export function attachmentDisposition(name: string | null | undefined): string {
  const raw = typeof name === 'string' && name.length > 0 ? name : 'download';
  const fallback = raw.replace(/[^\x20-\x7e]|["\\]/g, '_').slice(0, 200) || 'download';
  const encoded = encodeURIComponent(raw).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
