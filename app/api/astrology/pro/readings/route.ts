/**
 * READING-DESK-01 — the astrologer's reading of one chart, owner-only.
 *
 * GET    ?chart=<savedChartId|mine> → the reading, or { reading: null }.
 * PUT    { chart, doc, expectedVersion } → create (null) or replace (the version read).
 * DELETE ?chart=<savedChartId|mine> → delete the reading.
 *
 * The owner is always the verified session member; no route accepts a member
 * id from the browser. A chart that is not the owner's is reported exactly as
 * a chart that does not exist. The document is stored encrypted only and is
 * never logged, never sent to MAIA, and never shared. A stale save is refused
 * with 409 and the current version; it is not merged.
 */
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { isOversize, validateReadingDoc } from '@/lib/astrology/proReading';
import { deleteReading, getReading, saveReading } from '@/lib/astrology/proReadingStore';
import { isSavedChartId } from '@/lib/astrology/proSavedCharts';
import { PRO_RESPONSE_HEADERS, proError, proOwnerStillCurrent, resolveProOwner } from '@/lib/astrology/proRouteAccess';

/** Well above the largest valid reading (60,000 characters), so only abuse reaches it. */
const MAX_BODY_BYTES = 400_000;

type Chart = { ok: true; chartId: string | null } | { ok: false; response: NextResponse };

function parseChart(value: unknown): Chart {
  if (value === 'mine') return { ok: true, chartId: null };
  if (isSavedChartId(value)) return { ok: true, chartId: value };
  // A malformed id names no chart of the owner's.
  return { ok: false, response: proError(404, 'saved_chart_not_found') };
}

/** Only `chart` is read from the query; anything else, including an owner, is refused. */
function chartFromQuery(request: NextRequest): Chart {
  const names = Array.from(request.nextUrl.searchParams.keys());
  if (names.length !== 1 || names[0] !== 'chart') return { ok: false, response: proError(400, 'unexpected_field') };
  return parseChart(request.nextUrl.searchParams.get('chart'));
}

export async function GET(request: NextRequest) {
  const owner = await resolveProOwner(request, false);
  if (!owner.ok) return owner.response;
  const chart = chartFromQuery(request);
  if (!chart.ok) return chart.response;
  try {
    const result = await getReading(owner.memberId, chart.chartId);
    if (result.status === 'not_found') return proError(404, 'saved_chart_not_found');
    if (result.status === 'unreadable') return proError(503, 'reading_unreadable');
    // Never release content on an access decision made before the read.
    if (!(await proOwnerStillCurrent(request, owner.memberId))) return proError(401, 'session_changed');
    return NextResponse.json({ reading: result.reading }, { headers: PRO_RESPONSE_HEADERS });
  } catch {
    return proError(503, 'reading_unavailable');
  }
}

export async function PUT(request: NextRequest) {
  const owner = await resolveProOwner(request, true);
  if (!owner.ok) return owner.response;

  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) return proError(413, 'reading_too_large');
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return proError(400, 'invalid_request');
  }
  if (raw.length > MAX_BODY_BYTES) return proError(413, 'reading_too_large');
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return proError(400, 'invalid_request');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return proError(400, 'invalid_request');
  const input = body as Record<string, unknown>;
  // Exactly these fields: an owner, a member id or anything else is refused, never read.
  if (Object.keys(input).sort().join(',') !== 'chart,doc,expectedVersion') return proError(400, 'unexpected_field');

  const expected = input.expectedVersion;
  if (expected !== null && (!Number.isInteger(expected) || (expected as number) < 1)) return proError(400, 'invalid_version');
  const chart = parseChart(input.chart);
  if (!chart.ok) return chart.response;
  const doc = validateReadingDoc(input.doc);
  if (!doc.ok) return proError(isOversize(doc.error) ? 413 : 400, isOversize(doc.error) ? 'reading_too_large' : 'invalid_reading');

  try {
    if (!(await proOwnerStillCurrent(request, owner.memberId))) return proError(401, 'session_changed');
    const result = await saveReading(owner.memberId, chart.chartId, doc.doc, expected as number | null);
    if (result.status === 'not_found') return proError(404, 'saved_chart_not_found');
    if (result.status === 'invalid') return proError(400, 'invalid_reading');
    if (result.status === 'conflict') {
      return NextResponse.json({ error: 'version_conflict', version: result.version }, { status: 409, headers: PRO_RESPONSE_HEADERS });
    }
    return NextResponse.json({ version: result.version, updatedAt: result.updatedAt }, { headers: PRO_RESPONSE_HEADERS });
  } catch {
    return proError(503, 'reading_not_saved');
  }
}

export async function DELETE(request: NextRequest) {
  const owner = await resolveProOwner(request, true);
  if (!owner.ok) return owner.response;
  const chart = chartFromQuery(request);
  if (!chart.ok) return chart.response;
  try {
    if (!(await proOwnerStillCurrent(request, owner.memberId))) return proError(401, 'session_changed');
    const result = await deleteReading(owner.memberId, chart.chartId);
    if (result.status === 'not_found') return proError(404, 'saved_chart_not_found');
    return NextResponse.json({ deleted: result.deleted }, { headers: PRO_RESPONSE_HEADERS });
  } catch {
    return proError(503, 'reading_not_deleted');
  }
}
