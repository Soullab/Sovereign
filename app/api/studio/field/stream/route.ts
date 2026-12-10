export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export async function generateStaticParams() { return []; }

/**
 * FIELD STREAM — "something in your field changed" (SSE).
 *
 * Emits a `changed` event carrying only an opaque version fingerprint, never row
 * content. The page reacts by re-running its own (authenticated, scoped) loads.
 * The fingerprint is a hash over this practitioner's OWN rows in the same scope
 * as the other field routes (attention / events / people / notes) — it observes
 * what the person wrote or chose; it computes nothing about it.
 *
 * Pattern follows app/api/team/channels/[channelId]/stream: server-side polling
 * with backoff, EventSource-friendly. No websockets, no LISTEN/NOTIFY.
 */

import { NextRequest } from 'next/server';
import db from '@/lib/db/postgres';
import { getCurrentPractitioner } from '@/lib/auth/getCurrentPractitioner';

const INTERVALS = [3000, 5000, 8000, 12000];
const MAX_LIFETIME_MS = 15 * 60 * 1000; // EventSource reconnects, which re-checks auth
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_STREAMS_PER_PRACTITIONER = 4;
const openStreams = new Map<string, number>();

function scopeClause(teamId: string | null, includePersonal: boolean): string {
  if (!teamId) return 'AND team_id IS NULL';
  return includePersonal ? 'AND (team_id = $2 OR team_id IS NULL)' : 'AND team_id = $2';
}

async function fingerprint(practitionerId: string, teamId: string | null, includePersonal: boolean): Promise<string> {
  const scope = scopeClause(teamId, includePersonal);
  const params = teamId ? [practitionerId, teamId] : [practitionerId];
  const part = (table: string) =>
    `(SELECT COALESCE(md5(string_agg(t::text, '|' ORDER BY t.id)), '') FROM ${table} t WHERE practitioner_id = $1 ${scope})`;
  const res = await db.query(
    `SELECT ${part('field_attention')} AS a, ${part('field_events')} AS e,
            ${part('field_people')} AS p, ${part('field_notes')} AS n,
            ${part('studio_changes')} AS c, ${part('studio_decisions')} AS d`,
    params,
  );
  const r = res.rows[0] || {};
  return `${r.a ?? ''}.${r.e ?? ''}.${r.p ?? ''}.${r.n ?? ''}.${r.c ?? ''}.${r.d ?? ''}`;
}

export async function GET(request: NextRequest) {
  if (process.env.CAPACITOR_BUILD) {
    return new Response('SSE not available in static export', { status: 200 });
  }
  const identity = await getCurrentPractitioner(request);
  if (!identity) return new Response('Unauthorized', { status: 401 });
  const { practitionerId } = identity;
  const teamId = request.nextUrl.searchParams.get('teamId') || null;
  if (teamId && !UUID_RE.test(teamId)) return new Response('Invalid teamId', { status: 400 });
  const includePersonal = request.nextUrl.searchParams.get('includePersonal') !== 'false';

  if ((openStreams.get(practitionerId) ?? 0) >= MAX_STREAMS_PER_PRACTITIONER) {
    return new Response('Too many streams', { status: 429 });
  }
  openStreams.set(practitionerId, (openStreams.get(practitionerId) ?? 0) + 1);

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      let idle = 0;
      let last: string | null = null;
      let closed = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let lifetime: ReturnType<typeof setTimeout> | null = null;

      const shutdown = () => {
        if (closed && !timer && !lifetime) return;
        closed = true;
        if (timer) { clearTimeout(timer); timer = null; }
        if (lifetime) { clearTimeout(lifetime); lifetime = null; }
        const n = (openStreams.get(practitionerId) ?? 1) - 1;
        if (n <= 0) openStreams.delete(practitionerId); else openStreams.set(practitionerId, n);
        try { controller.close(); } catch { /* ignore */ }
      };
      lifetime = setTimeout(shutdown, MAX_LIFETIME_MS);

      const emit = (lines: string[]) => {
        if (closed) return;
        try { controller.enqueue(encoder.encode(lines.join('\n') + '\n\n')); } catch { closed = true; }
      };

      emit(['retry: 5000']);
      emit(['event: ready', 'data: {}']);

      const tick = async () => {
        if (closed) return;
        try {
          const fp = await fingerprint(practitionerId, teamId, includePersonal);
          if (last === null) {
            last = fp; // baseline — the page has just loaded
            emit([': keepalive']);
          } else if (fp !== last) {
            last = fp;
            idle = 0;
            emit(['event: changed', `data: ${JSON.stringify({ version: fp })}`]);
          } else {
            idle++;
            emit([`: keepalive ${Date.now()}`]);
          }
        } catch {
          // table pending / transient DB error — stay quiet, client keeps current behaviour
          idle++;
          emit([': keepalive']);
        }
        if (!closed) timer = setTimeout(tick, INTERVALS[Math.min(idle, INTERVALS.length - 1)]);
      };
      timer = setTimeout(tick, 0);

      request.signal.addEventListener('abort', shutdown);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
