/**
 * The request side of encrypted Sources intake, ready for the route to call once the hold is lifted.
 *
 * Deliberately NOT wired: POST /api/writers-studio/sources still answers 423 before reading anything
 * (sourcesPostHold.test.ts). Lifting the hold is one reviewed change: the route calls receiveStudioSource, and
 * SOURCE_UPLOADS_HELD and sourcesPostHold.test.ts change with it, after recovery and security acceptance and the
 * founder's yes.
 *
 * Order matters and is tested: posture and configuration are settled before the body is read, so a Sanctuary upload
 * never reaches a parser, the vault or the database.
 */
import { NextResponse } from 'next/server';
import { TurnPosture } from '@/lib/sanctuary/turnPosture';
import { writerSourceKeyProviderConfigured } from '@/lib/manuscript/source/sourceKeyAuthority';
import { acceptStudioSource, StudioSourceRefused, STUDIO_SOURCE_MAX_BYTES, type IntakeRefusal } from './intake';

export const POSTURE_HEADER = 'x-maia-sanctuary';
const NO_STORE = { 'Cache-Control': 'no-store' };

const REFUSAL: Record<IntakeRefusal, { status: number; error: string }> = {
  sanctuary: { status: 423, error: 'Sanctuary is on. Files are not kept during Sanctuary.' },
  not_configured: { status: 503, error: "Adding files isn't available just now. Nothing was saved." },
  empty: { status: 400, error: 'That file is empty.' },
  too_large: { status: 413, error: 'That file is larger than 25 MB.' },
  unsupported_type: {
    status: 415,
    error: 'That kind of file can’t be added yet. Text, Word, PDF and photos (JPG, PNG, HEIC, TIFF, WebP) can.',
  },
  content_mismatch: { status: 415, error: "That file's contents don't match its name." },
};

function refuse(reason: IntakeRefusal): NextResponse {
  const { status, error } = REFUSAL[reason];
  return NextResponse.json({ error, code: reason }, { status, headers: NO_STORE });
}

export async function receiveStudioSource(request: Request, memberId: string): Promise<NextResponse> {
  const claim = request.headers.get(POSTURE_HEADER);
  if (claim !== 'true' && claim !== 'false') {
    return NextResponse.json(
      { error: 'Choose Ordinary or Sanctuary first. Nothing was saved.', code: 'posture_required' },
      { status: 428, headers: NO_STORE },
    );
  }
  if (TurnPosture.resolve({ sanctuary: claim === 'true' }).sanctuary) return refuse('sanctuary');
  if (!writerSourceKeyProviderConfigured()) return refuse('not_configured');

  // The body is buffered by formData(), so its size must be known and bounded first. A request without a declared length
  // (chunked) is refused rather than read; browsers always declare it for a form upload.
  const raw = request.headers.get('content-length');
  const declared = raw !== null && /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isFinite(declared)) {
    return NextResponse.json({ error: 'Upload size unknown. Nothing was saved.', code: 'length_required' },
      { status: 411, headers: NO_STORE });
  }
  if (declared > STUDIO_SOURCE_MAX_BYTES + 64 * 1024) return refuse('too_large');

  let file: File | null = null;
  try {
    const value = (await request.formData()).get('file');
    file = value instanceof File ? value : null;
  } catch {
    file = null;
  }
  if (!file) return NextResponse.json({ error: 'No file was sent.' }, { status: 400, headers: NO_STORE });
  if (file.size > STUDIO_SOURCE_MAX_BYTES) return refuse('too_large');

  try {
    const source = await acceptStudioSource({
      memberId,
      sanctuary: false,
      name: file.name,
      bytes: Buffer.from(await file.arrayBuffer()),
    });
    return NextResponse.json({ source }, { status: 201, headers: NO_STORE });
  } catch (error) {
    if (error instanceof StudioSourceRefused) return refuse(error.reason);
    console.error('[writers-studio/sources] encrypted intake failed', { code: (error as Error)?.message });
    return NextResponse.json(
      { error: "That file couldn't be added just now. Nothing was saved." },
      { status: 500, headers: NO_STORE },
    );
  }
}
