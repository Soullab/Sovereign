/**
 * POST /api/admin/beta-testers/astrology/lookup   { email }
 *
 * Founder only. One exact, case-insensitive, trimmed email match. Returns
 * {found:false} or {found:true, memberId, username} and nothing else about the
 * member. No partial matching, no listing. More than one match is treated as
 * not found (it cannot name one member), and a lookup failure fails closed.
 */
import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/postgres';
import { requireProFounder } from '@/lib/astrology/proTesterAdminAuth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const gate = await requireProFounder(req);
  if (!gate.ok) return gate.response;
  if (!(req.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    // JSON only: a cross-site form or text/plain post cannot reach this route without a CORS preflight.
    return NextResponse.json({ error: 'JSON required' }, { status: 415 });
  }

  let email: string;
  try {
    const body = await req.json();
    if (typeof body?.email !== 'string') throw new Error('email');
    email = body.email.trim().toLowerCase();
  } catch {
    return NextResponse.json({ error: 'An email address is required' }, { status: 400 });
  }
  if (email.length === 0 || email.length > 320) {
    return NextResponse.json({ error: 'An email address is required' }, { status: 400 });
  }

  try {
    const result = await query<{ id: string; username: string | null }>(
      'SELECT id, username FROM members WHERE lower(btrim(email)) = $1 LIMIT 2',
      [email],
    );
    if (result.rows.length !== 1) return NextResponse.json({ found: false });
    return NextResponse.json({ found: true, memberId: result.rows[0].id, username: result.rows[0].username });
  } catch (err) {
    console.error('[admin/beta-testers/astrology/lookup] DB error:', err);
    return NextResponse.json({ error: 'Database error' }, { status: 500 });
  }
}
