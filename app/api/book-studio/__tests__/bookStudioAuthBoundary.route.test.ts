/**
 * Book Studio server actions: who may run them (security review 2026-12-07, #1962).
 *
 * - render, render/epub and drafts/from-idea are founder-only: they run pandoc
 *   or write files on the server.
 * - drafts/from-idea also refuses an idea id that could name another folder.
 * - import-docx needs a signed-in member (members use it through MAIA capture);
 *   it converts and returns text and stores nothing.
 *
 * Each test fails if its check is removed.
 */
import path from 'node:path';

jest.mock('@/lib/founder/founderAuth', () => ({ requireFounder: jest.fn() }));
jest.mock('@/lib/auth/serverSessions', () => ({ getCurrentSession: jest.fn() }));
jest.mock('@/lib/manuscript/render/pagedPdf', () => ({ renderHtmlToPdf: jest.fn() }));
jest.mock('node:child_process', () => ({ execFileSync: jest.fn(() => 'converted') }));
jest.mock('fs', () => {
  const actual = jest.requireActual('fs');
  return { ...actual, promises: { ...actual.promises, mkdir: jest.fn(async () => undefined), writeFile: jest.fn(async () => undefined) } };
});

import { requireFounder } from '@/lib/founder/founderAuth';
import { getCurrentSession } from '@/lib/auth/serverSessions';
import { execFileSync } from 'node:child_process';
import { promises as fsp } from 'fs';
import { POST as renderPdf } from '../render/route';
import { POST as renderEpub } from '../render/epub/route';
import { POST as fromIdea } from '../drafts/from-idea/route';
import { POST as importDocx } from '../import-docx/route';
import { NextRequest } from 'next/server';

const founder = requireFounder as jest.Mock;
const session = getCurrentSession as jest.Mock;
const pandoc = execFileSync as jest.Mock;
const writeFile = fsp.writeFile as unknown as jest.Mock;

const MEMBER = '22222222-2222-4222-8222-222222222222';
const FOUNDER = '11111111-1111-4111-8111-111111111111';

function ideaRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/book-studio/drafts/from-idea', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
}
function docxRequest(): Request {
  const form = new FormData();
  form.append('file', new File([Buffer.from('fictional')], 'fictional.docx'));
  return new Request('http://localhost/api/book-studio/import-docx', { method: 'POST', body: form });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('render and render/epub are founder-only', () => {
  it.each([
    ['signed out', { ok: false, status: 401, error: 'Authentication required' }],
    ['a member', { ok: false, status: 403, error: 'Founder access required' }],
  ])('%s is refused and nothing runs', async (_who, result) => {
    founder.mockResolvedValue(result);
    for (const run of [renderPdf, renderEpub]) {
      const res = await run();
      expect(res.status).toBe(result.status);
    }
    expect(pandoc).not.toHaveBeenCalled();
  });
});

describe('drafts/from-idea is founder-only and stays in its folder', () => {
  it('a member is refused and nothing is written', async () => {
    founder.mockResolvedValue({ ok: false, status: 403, error: 'Founder access required' });
    const res = await fromIdea(ideaRequest({ ideaId: 'idea-1', title: 'T', content: 'C' }));
    expect(res.status).toBe(403);
    expect(writeFile).not.toHaveBeenCalled();
  });

  it.each(['a-/../x', '../../x', 'a/b', 'a\\b', '', 'x'.repeat(81), 'é'])(
    'the founder with idea id %j is refused and nothing is written', async (ideaId) => {
      founder.mockResolvedValue({ ok: true, memberId: FOUNDER });
      const res = await fromIdea(ideaRequest({ ideaId, title: 'Title', content: 'C' }));
      expect(res.status).toBe(400);
      expect(writeFile).not.toHaveBeenCalled();
    },
  );

  it('the founder with a plain idea id writes one file directly inside the drafts folder', async () => {
    founder.mockResolvedValue({ ok: true, memberId: FOUNDER });
    const res = await fromIdea(ideaRequest({ ideaId: 'idea_1-A', title: 'A Title', content: 'C' }));
    expect(res.status).toBe(200);
    expect(writeFile).toHaveBeenCalledTimes(1);
    const written = writeFile.mock.calls[0][0] as string;
    expect(path.dirname(written)).toBe(path.join(process.cwd(), 'docs', 'book-studio', 'drafts'));
  });
});

describe('import-docx needs a signed-in member', () => {
  it('signed out is refused and pandoc never runs', async () => {
    session.mockResolvedValue(null);
    const res = await importDocx(docxRequest());
    expect(res.status).toBe(401);
    expect(pandoc).not.toHaveBeenCalled();
  });

  it('a signed-in member still converts', async () => {
    session.mockResolvedValue({ memberId: MEMBER });
    const res = await importDocx(docxRequest());
    expect(res.status).toBe(200);
    expect(pandoc).toHaveBeenCalledTimes(1);
  });
});
