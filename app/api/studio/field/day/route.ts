export const dynamic = 'force-dynamic';
export async function generateStaticParams() { return []; }

/**
 * FIELD DAY — the practitioner's day-scoped state strip (inner weather, custom
 * words, "what inspires you", chosen quote). PERSONAL: keyed by practitioner + day,
 * never team-shared. Person-authored only — the system infers nothing here.
 *
 * GET ?day=YYYY-MM-DD → { day, weather, customWords, inspiration, quoteIndex }
 *   (null = never set that day; '' = the person cleared it)
 * PUT { day, weather?, customWords?, inspiration?, quoteIndex? } — only the fields
 *   present in the body are written.
 */

import { NextRequest, NextResponse } from 'next/server';
import db from '@/lib/db/postgres';
import { getCurrentPractitioner } from '@/lib/auth/getCurrentPractitioner';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
function isRealDate(d: string): boolean {
  if (!DAY_RE.test(d)) return false;
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
}
const MAX_WORD = 40;
const MAX_WORDS = 12;
const MAX_INSPIRATION = 500;
const MAX_QUOTE_INDEX = 100000;

function shape(day: string, row?: Record<string, unknown>) {
  return {
    day,
    weather: (row?.weather as string | null) ?? null,
    customWords: (row?.custom_words as string[] | undefined) ?? [],
    inspiration: (row?.inspiration as string | null) ?? null,
    quoteIndex: (row?.quote_index as number | null) ?? null,
  };
}

export async function GET(request: NextRequest) {
  const day = request.nextUrl.searchParams.get('day') || '';
  try {
    const identity = await getCurrentPractitioner(request);
    if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!isRealDate(day)) return NextResponse.json({ error: 'Invalid day' }, { status: 400 });
    const result = await db.query(
      `SELECT weather, custom_words, inspiration, quote_index
         FROM field_day_state WHERE practitioner_id = $1 AND day = $2`,
      [identity.practitionerId, day],
    );
    return NextResponse.json(shape(day, result.rows[0]));
  } catch (error) {
    console.warn('[Field Day] GET error (table pending?):', error instanceof Error ? error.message : error);
    return NextResponse.json(shape(day));
  }
}

export async function PUT(request: NextRequest) {
  try {
    const identity = await getCurrentPractitioner(request);
    if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Invalid body' }, { status: 400 });
    }
    const day = typeof body.day === 'string' ? body.day : '';
    if (!isRealDate(day)) return NextResponse.json({ error: 'Invalid day' }, { status: 400 });

    const hasWeather = 'weather' in body;
    const hasWords = 'customWords' in body;
    const hasInsp = 'inspiration' in body;
    const hasQuote = 'quoteIndex' in body;
    if (!hasWeather && !hasWords && !hasInsp && !hasQuote) {
      return NextResponse.json({ error: 'Nothing to save' }, { status: 400 });
    }

    // null from the client = "cleared" → stored as '' so it differs from never-set.
    const weather = hasWeather ? (typeof body.weather === 'string' ? body.weather.trim().slice(0, MAX_WORD) : '') : null;
    const inspiration = hasInsp ? (typeof body.inspiration === 'string' ? body.inspiration.trim() : '') : null;
    if (inspiration && inspiration.length > MAX_INSPIRATION) {
      return NextResponse.json({ error: 'Inspiration is too long' }, { status: 400 });
    }
    let words: string[] = [];
    if (hasWords) {
      if (!Array.isArray(body.customWords)) return NextResponse.json({ error: 'customWords must be a list' }, { status: 400 });
      words = Array.from(new Set(
        (body.customWords as unknown[]).filter((w): w is string => typeof w === 'string')
          .map((w) => w.trim().slice(0, MAX_WORD)).filter(Boolean),
      )).slice(-MAX_WORDS);
    }
    let quote: number | null = null;
    if (hasQuote && body.quoteIndex !== null) {
      const n = Number(body.quoteIndex);
      if (!Number.isInteger(n) || n < 0 || n > MAX_QUOTE_INDEX) return NextResponse.json({ error: 'Invalid quoteIndex' }, { status: 400 });
      quote = n;
    }

    const result = await db.query(
      `INSERT INTO field_day_state (practitioner_id, day, weather, custom_words, inspiration, quote_index)
       VALUES ($1, $2, $4, $6, $8, $10)
       ON CONFLICT (practitioner_id, day) DO UPDATE SET
         weather      = CASE WHEN $3::boolean THEN EXCLUDED.weather      ELSE field_day_state.weather      END,
         custom_words = CASE WHEN $5::boolean THEN EXCLUDED.custom_words ELSE field_day_state.custom_words END,
         inspiration  = CASE WHEN $7::boolean THEN EXCLUDED.inspiration  ELSE field_day_state.inspiration  END,
         quote_index  = CASE WHEN $9::boolean THEN EXCLUDED.quote_index  ELSE field_day_state.quote_index  END,
         updated_at   = now()
       RETURNING weather, custom_words, inspiration, quote_index`,
      [identity.practitionerId, day, hasWeather, weather, hasWords, words, hasInsp, inspiration, hasQuote, quote],
    );
    return NextResponse.json(shape(day, result.rows[0]));
  } catch (error) {
    console.error('[Field Day] PUT error:', error);
    return NextResponse.json({ error: 'Failed to save' }, { status: 500 });
  }
}
