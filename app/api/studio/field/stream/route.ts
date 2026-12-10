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
            ${part('field_people')} AS p, ${part('field_notes')} AS n`,
    params,
  );
  const r = res.rows[0] || {};
  return `${r.a ?? ''}.${r.e ?? ''}.${r.p ?? ''}.${r.n ?? ''}`;
}

export async function GET(request: NextRequest) {
  if (process.env.CAPACITOR_BUILD) {
    return new Response('SSE not available in static export', { status: 200 });
  }
  const identity = await getCurrentPractitioner(request);
  if (!identity) return new Response('Unauthorized', { status: 401 });
  const { practitionerId } = identity;
  const teamId = request.nextUrl.searchParams.get('teamId') || null;
  const includePersonal = request.nextUrl.searchParams.get('includePersonal') !== 'false';

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      let idle = 0;
      let last: string | null = null;
      let closed = false;
      let timer: ReturnType<typeof setTimeout> | null = null;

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
        timer = setTimeout(tick, INTERVALS[Math.min(idle, INTERVALS.length - 1)]);
      };
      timer = setTimeout(tick, 0);

      request.signal.addEventListener('abort', () => {
        closed = true;
        if (timer) clearTimeout(timer);
        try { controller.close(); } catch { /* ignore */ }
      });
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
