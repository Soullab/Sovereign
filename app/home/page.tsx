/* SOULLAB Home: Emergence is the default Home (#1875, founder decision 2026-12-11); Living Field v3 remains an owner-review candidate. */
import { randomBytes } from 'node:crypto';
import { requireMemberId } from '@/lib/auth/session';
import { query } from '@/lib/db/postgres';
import { HouseExperience } from '@/app/house/page';
import { cabinHousePreferences } from '@/app/house/houseData';
import { placeById } from '@/lib/house/catalog';
import { readHousePreferences } from '@/lib/house/preferencesStore';
import { visibleHouseCenter, visibleHouseShortcuts } from '@/lib/house/preferences';
import { proRoomsForMember } from '@/lib/house/proRooms';
import { arrangeMyStudios } from '@/lib/house/myStudios';
import { HomeThreshold } from './HomeThreshold';
import { FieldV3Shell } from './FieldV3Shell';
import { EmergenceFieldShell } from './EmergenceFieldShell';
import { continueWorkHref } from './emergenceDoors';
import { isTesterGatedAstrologyPage, memberIsAstrologyTester } from '@/lib/astrology/testerGate';
import { writerStudioAdmissionForMember } from '@/lib/writersStudio/admissionServer';

export const dynamic = 'force-dynamic';

async function authenticatedMemberId(): Promise<string | null> {
  try { return await requireMemberId(); }
  catch (error) {
    if (error instanceof Error && error.message === 'AUTH_REQUIRED') return null;
    throw error;
  }
}

/** Greeting name and the member's own Works, shared by both field candidates. */
async function fieldMember(memberId: string): Promise<{ greetingName: string; works: string[] } | null> {
  const member = await query('SELECT name, preferred_name FROM members WHERE id = $1', [memberId]);
  if (member.rows.length !== 1) return null;
  // The member's chosen form of address is authoritative. A full preferred
  // name is intentional; only the fallback registered name uses a first word.
  // Never derive a name by stripping fictional/test labels or guessing identity.
  const preferredName = typeof member.rows[0].preferred_name === 'string'
    ? member.rows[0].preferred_name.trim() : '';
  const registeredName = typeof member.rows[0].name === 'string'
    ? member.rows[0].name.trim() : '';
  const greetingName = (preferredName || registeredName.split(/\s+/)[0] || 'there').slice(0, 45);
  // The same strict owner/declarer/manuscript proof as corrected H0R1.
  const works = await query(`
    SELECT w.title
      FROM living_works w
     WHERE w.member_id = $1
       AND EXISTS (
         SELECT 1 FROM living_work_expressions e
           JOIN member_manuscripts m ON m.id = e.expression_id
          WHERE e.living_work_id = w.id
            AND e.expression_type = 'manuscript'
            AND e.declared_by = $1
            AND m.member_id = $1
       )
     ORDER BY w.updated_at DESC
     LIMIT 2`, [memberId]);
  const displayTitles = (works.rows as {title?: string | null}[])
    .map(w => String(w.title || '').trim().slice(0,120))
    .filter(Boolean);
  return { greetingName, works: displayTitles };
}

/** The member's most recent Work, under the same strict owner/declarer/manuscript proof as fieldMember. */
async function continueWork(memberId: string) {
  const result = await query(`
    SELECT w.id AS work_id, w.title, e.expression_id AS manuscript_id
      FROM living_works w
      JOIN living_work_expressions e ON e.living_work_id = w.id
      JOIN member_manuscripts m ON m.id = e.expression_id
     WHERE w.member_id = $1
       AND e.expression_type = 'manuscript'
       AND e.declared_by = $1
       AND m.member_id = $1
     ORDER BY w.updated_at DESC, m.created_at DESC
     LIMIT 1`, [memberId]);
  const row = result.rows[0] as { work_id?: unknown; title?: unknown; manuscript_id?: unknown } | undefined;
  const title = String(row?.title || '').trim().slice(0, 120);
  const href = row ? continueWorkHref(row.work_id, row.manuscript_id) : null;
  return title && href ? { title, href } : null;
}

/** True only when Writer's Studio would admit this member; any failed check counts as no. */
async function studioAdmits(memberId: string): Promise<boolean> {
  try { return (await writerStudioAdmissionForMember(memberId)).allowed === true; }
  catch { return false; }
}

/**
 * Which Home a signed-in member meets at /home. Emergence is the default (founder decision
 * 2026-12-11, #1875). SOULLAB_HOME_DEFAULT=classic is the switch-back: the classic House
 * returns as the default without a code change. Any other value keeps Emergence.
 */
function defaultHomeField(): 'emergence' | 'classic' {
  return process.env.SOULLAB_HOME_DEFAULT === 'classic' ? 'classic' : 'emergence';
}

/** Emergence Home (#1875, accepted 2026-12-05): the same data House already reads, nothing new stored. */
async function EmergenceHome({ memberId }: { memberId: string }) {
  const fixture = await fieldMember(memberId);
  if (!fixture) return <HomeThreshold />;
  const cabinOffline = process.env.MAIA_CABIN_MODE === 'offline';
  const snapshot = cabinOffline ? cabinHousePreferences(memberId) : await readHousePreferences(memberId, query);
  // Each Pro room admits by its own grant (lib/house/proRooms.ts); a failed check admits no one.
  const proRooms = cabinOffline ? [] : await proRoomsForMember(memberId);
  const chosen = visibleHouseCenter(snapshot.preferences, snapshot.eligibleIds);
  // Writer's Studio admits by its own check (the same decision proxy.ts makes); fails closed.
  const writerAdmitted = await studioAdmits(memberId);
  // Founder direction 2026-12-13: a Studio the member opted into or paid for is always present.
  const writing = placeById('writing');
  const { studios } = arrangeMyStudios(chosen, proRooms, writerAdmitted && writing ? [writing] : []);
  // Here · Now is the member's own quick places (HouseQuickAccess), less any Studio My Studios
  // already shows, so nothing appears twice (founder direction 2026-12-13).
  const studioKeys = new Set(studios.map(({ key }) => key));
  const here = visibleHouseShortcuts(snapshot.preferences, snapshot.eligibleIds).filter(({ id }) => !studioKeys.has(id));
  // Continue opens Writer's Studio, so it is offered only to a member the Studio admits.
  // Otherwise the door would end on the invitation page.
  const work = writerAdmitted ? await continueWork(memberId) : null;
  // The sky line links to astrology only when proxy.ts would admit this member there (fails closed).
  const skyOpens = !isTesterGatedAstrologyPage('/astrology') || await memberIsAstrologyTester(memberId);
  const nonce = randomBytes(16).toString('hex');
  // No member IDs, tokens, raw conversation, or other-person data enter the iframe.
  return <EmergenceFieldShell
    firstName={fixture.greetingName}
    work={work}
    here={here.map(({ id, label, href, aliases }) => ({ key: id, label, href, terms: aliases }))}
    studios={studios.map(({ key, label, href }) => ({ key, label, href }))}
    skyOpens={skyOpens}
    nonce={nonce}/>;
}

type HomeProps = { searchParams?: Promise<{ field?: string }> };
export default async function HomePage({ searchParams }: HomeProps) {
  const memberId = await authenticatedMemberId();
  if (!memberId) return <HomeThreshold />;
  const p = (await searchParams) || {};
  // Living Field v3 stays an owner-review candidate: it renders only on an explicit ?field=v3.
  if (p.field !== 'v3') {
    // Emergence is the Home (#1875). ?field=classic, or the switch-back, shows the classic House;
    // ?field=emergence always shows Emergence. The House itself also remains at /house.
    const field = p.field === 'emergence' || p.field === 'classic' ? p.field : defaultHomeField();
    if (field === 'emergence') return <EmergenceHome memberId={memberId} />;
    return <HouseExperience current="home" />;
  }
  const fixture = await fieldMember(memberId);
  if (!fixture) return <HomeThreshold />;
  const nonce = randomBytes(16).toString('hex');
  // No member IDs, tokens, raw conversation, or
  // other-person data enter the iframe. Every destination is reauthorized by
  // the actual application when opened.
  return <FieldV3Shell firstName={fixture.greetingName} works={fixture.works} nonce={nonce}/>;
}
