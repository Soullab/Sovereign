/**
 * Creative Collections request guards (#2417 slice 2C).
 *
 * Members: the existing admin auth (D4), Creative Field roles, personal sessions only. The
 * shared admin password identifies no one, so it is refused, as on the stage 1 route.
 * When #2564 lands, admin_support joins CREATIVE_FIELD_ROLES there; nothing here changes.
 *
 * Worker: a scoped bearer token (only its SHA-256 is stored). It reaches the worker routes
 * and nothing else; member routes never accept it.
 *
 * Everything answers no-store, and 404 while the feature flag is off.
 */
import { NextRequest, NextResponse } from 'next/server';

import { adminUnauthorized, checkAdminAuth } from '@/lib/admin/adminAuth';
import { CREATIVE_FIELD_ROLES } from '@/lib/creative/toolRegistry';

import { creativeCollectionsEnabled, NotConfigured } from './config';
import { CreativeError, workerForToken, type Actor } from './store';

export const NO_STORE = { 'Cache-Control': 'no-store, private', 'X-Content-Type-Options': 'nosniff' };

export function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

const off = () => json({ error: 'Not found' }, 404);

export async function memberActor(req: NextRequest): Promise<Actor | NextResponse> {
  if (!creativeCollectionsEnabled()) return off();
  const auth = await checkAdminAuth(req, CREATIVE_FIELD_ROLES);
  if (!auth.authed) return adminUnauthorized();
  if (auth.via !== 'member' || !auth.memberId) {
    return json({ error: 'Sign in with your own account. The shared admin password is not accepted here.' }, 403);
  }
  return { memberId: auth.memberId, role: auth.role };
}

export async function workerActor(req: NextRequest): Promise<{ tokenId: string } | NextResponse> {
  if (!creativeCollectionsEnabled()) return off();
  const m = /^Bearer (cw_[0-9a-f]{64})$/.exec(req.headers.get('authorization') ?? '');
  const w = await workerForToken(m?.[1] ?? null);
  if (!w) return json({ error: 'Unauthorized' }, 401);
  return w;
}

export function leaseOf(req: NextRequest): string | null {
  return req.headers.get('x-creative-lease');
}

/** Turn known refusals into answers; anything else is a 500 that names nothing. */
export async function answer(fn: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof CreativeError) return json({ error: e.message, code: e.code }, e.status);
    if (e instanceof NotConfigured) return json({ error: 'Creative Collections is not set up yet' }, 503);
    console.error('[creative-collections] unexpected error', (e as Error)?.name);
    return json({ error: 'Something went wrong' }, 500);
  }
}

export async function bodyBytes(req: NextRequest, max: number): Promise<Uint8Array> {
  const len = Number(req.headers.get('content-length') ?? '0');
  if (len > max) throw new CreativeError(413, 'too_large', 'Too large');
  const b = new Uint8Array(await req.arrayBuffer());
  if (b.length > max) throw new CreativeError(413, 'too_large', 'Too large');
  return b;
}

export async function bodyJson<T>(req: NextRequest, max = 16 * 1024): Promise<T> {
  const b = await bodyBytes(req, max);
  try {
    return JSON.parse(Buffer.from(b).toString('utf8')) as T;
  } catch {
    throw new CreativeError(400, 'bad_json', 'Malformed request');
  }
}
