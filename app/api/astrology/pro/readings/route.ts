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
import { createCalculatorObjectReader, type CalculatorFailure } from '@/lib/astrology/calculatorRequests';
import { PRO_RESPONSE_HEADERS, proError, proOwnerStillCurrent, resolveProOwner } from '@/lib/astrology/proRouteAccess';

/** Well above the largest valid reading (60,000 characters), so only abuse reaches it. */
const MAX_BODY_BYTES = 400_000;

/**
 * The body is read by the same governed reader as the astrology calculators
 * (lib/astrology/calculatorRequests.ts): bytes are counted as they stream, so
 * a chunked body or a false Content-Length is stopped at the limit rather than
 * buffered whole; a read that stalls is answered at the 5-second deadline
 * without waiting for the transport to cooperate; a client that disconnects
 * stops the read; only a few bodies are read at once per process; the buffer
 * is zeroed afterwards; and the text must be valid UTF-8 JSON. This route has
 * its own instance, with its own ceiling and slots, so the calculators' reader
 * is never widened or shared.
 */
const READER_SYMBOL = Symbol.for('soullab.astrology.proReadingBodyReader.v1');
function readReadingBody(request: Request) {
  const registry = globalThis as typeof globalThis & Record<symbol, ReturnType<typeof createCalculatorObjectReader> | undefined>;
  const reader = registry[READER_SYMBOL] ??
    (registry[READER_SYMBOL] = createCalculatorObjectReader({
      schedule: (callback, milliseconds) => setTimeout(callback, milliseconds),
      clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      maxBodyCeiling: MAX_BODY_BYTES,
    }));
  return reader(request, MAX_BODY_BYTES);
}

/** The reader's refusals, in this route's own words; no reader code reaches the browser. */
function bodyRefusal(failure: CalculatorFailure): NextResponse {
  if (failure.status === 413) return proError(413, 'reading_too_large');
  if (failure.status === 408) return proError(408, 'reading_body_timeout');
  if (failure.status === 429) {
    const res = proError(429, 'reading_busy');
    res.headers.set('Retry-After', String(failure.retryAfter ?? 1));
    return res;
  }
  return proError(400, 'invalid_request');
}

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

  // A declared length over the limit is refused before any byte is read. The
  // declared length is never trusted otherwise: the reader counts real bytes.
  const declared = request.headers.get('content-length');
  if (declared !== null && /^\d+$/.test(declared.trim()) && Number(declared.trim()) > MAX_BODY_BYTES) {
    return proError(413, 'reading_too_large');
  }
  const body = await readReadingBody(request);
  if (!body.ok) return bodyRefusal(body);
  const input = body.value;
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
