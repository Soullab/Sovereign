/**
 * Who is asking, for every Stellium route.
 *
 * The owner of what a Stellium route reads or changes is always the verified session's own member and that
 * member's own practice. An id that names an owner and arrives in the query string, body or path
 * (practitionerId, memberId, userId ...) is ignored, never trusted.
 *
 * The two owner ids differ by table, so each route must use the one its table references:
 *   - practice id (practitioners.id): practitioner_clients, practitioner_settings, practitioner_tier_pricing
 *   - member id   (members.id):       practitioner_sessions, practitioner_personas, marketing_contacts,
 *                                      marketing_campaigns, email_templates, social_content, lead_magnets,
 *                                      marketing_analytics
 * (foreign keys per database/baseline/0001_baseline_2026-09-01.sql).
 */

import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/postgres';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';

export type SessionMember = { memberId: string };
export type SessionPractice = { memberId: string; practitionerId: string };
type Refusal = { response: NextResponse };

/** The verified session member, or the 401 to send. */
export async function sessionMember(request: NextRequest): Promise<SessionMember | Refusal> {
  const memberId = await getMemberIdFromRequest(request);
  if (!memberId) {
    return { response: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) };
  }
  return { memberId };
}

/**
 * The verified session member and that member's own practice (practitioners.id), or the response to send:
 * 401 without a session, 403 when the member has no practice.
 */
export async function sessionPractice(request: NextRequest): Promise<SessionPractice | Refusal> {
  const member = await sessionMember(request);
  if ('response' in member) return member;
  const own = await query<{ id: string }>('SELECT id FROM practitioners WHERE member_id = $1', [member.memberId]);
  const practitionerId = own.rows[0]?.id;
  if (!practitionerId) {
    return { response: NextResponse.json({ error: 'Not a practitioner' }, { status: 403 }) };
  }
  return { memberId: member.memberId, practitionerId };
}

/** True when the client (practitioner_clients.id) belongs to this practice (practitioners.id). */
export async function practiceOwnsClient(practitionerId: string, clientId: string): Promise<boolean> {
  const owned = await query('SELECT 1 FROM practitioner_clients WHERE id = $1 AND practitioner_id = $2', [clientId, practitionerId]);
  return owned.rows.length > 0;
}

/** True when the row of an owner-by-member table belongs to this member. `table` is a fixed literal, never input. */
export async function memberOwnsRow(
  table: 'marketing_campaigns' | 'email_templates' | 'practitioner_personas' | 'practitioner_sessions',
  memberId: string,
  rowId: string,
): Promise<boolean> {
  const owned = await query(`SELECT 1 FROM ${table} WHERE id = $1 AND practitioner_id = $2`, [rowId, memberId]);
  return owned.rows.length > 0;
}
