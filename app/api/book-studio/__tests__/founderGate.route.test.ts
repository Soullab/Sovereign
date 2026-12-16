/**
 * Book Studio founder-only actions, EXECUTED: idea → draft, print render and
 * e-book render answer only the founder, and a draft is written only inside
 * the drafts folder.
 */
import { NextRequest } from 'next/server';
import path from 'path';

const FOUNDER = '11111111-1111-4111-8111-111111111111';

jest.mock('@/lib/founder/founderAuth', () => ({
  requireFounder: jest.fn(async () => ({ ok: true, memberId: '11111111-1111-4111-8111-111111111111' })),
}));
jest.mock('fs', () => {
  const actual = jest.requireActual('fs');
  return {
    ...actual,
    promises: { ...actual.promises, mkdir: jest.fn(async () => undefined), writeFile: jest.fn(async () => undefined) },
  };
});
jest.mock('node:fs', () => {
  const actual = jest.requireActual('node:fs');
  return { ...actual, existsSync: jest.fn(() => false) };
});
jest.mock('node:child_process', () => ({ execFileSync: jest.fn(() => { throw new Error('not in tests'); }) }));
jest.mock('@/lib/manuscript/render/pagedPdf', () => ({ renderHtmlToPdf: jest.fn() }));

import { promises as fsp } from 'fs';
import { requireFounder } from '@/lib/founder/founderAuth';
import { POST as fromIdea } from '../drafts/from-idea/route';
import { POST as renderPdf } from '../render/route';
import { POST as renderEpub } from '../render/epub/route';

const founder = requireFounder as jest.Mock;
const writeFile = fsp.writeFile as unknown as jest.Mock;
const DRAFTS = path.resolve(process.cwd(), 'docs', 'book-studio', 'drafts');

function idea(body: Record<string, unknown>): NextRequest {
  return new NextRequest('http://localhost/api/book-studio/drafts/from-idea', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  founder.mockResolvedValue({ ok: true, memberId: FOUNDER });
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe.each([
  ['no session', { ok: false, status: 401, error: 'Authentication required' }],
  ['a member who is not the founder', { ok: false, status: 403, error: 'Founder access required' }],
])('refused for %s', (_label, refusal) => {
  beforeEach(() => founder.mockResolvedValue(refusal));

  it('idea → draft writes nothing', async () => {
    const res = await fromIdea(idea({ ideaId: 'idea-1', title: 'Fictional', content: 'Fictional text' }));
    expect(res.status).toBe(refusal.status);
    expect(writeFile).not.toHaveBeenCalled();
  });

  it('print render is refused', async () => {
    expect((await renderPdf()).status).toBe(refusal.status);
  });

  it('e-book render is refused', async () => {
    expect((await renderEpub()).status).toBe(refusal.status);
  });
});

describe('idea → draft for the founder', () => {
  it('writes the draft directly inside the drafts folder', async () => {
    const res = await fromIdea(idea({ ideaId: 'idea_1-A', title: 'A Fictional Title', content: 'Fictional text' }));
    expect(res.status).toBe(200);
    expect(writeFile).toHaveBeenCalledTimes(1);
    expect(path.dirname(writeFile.mock.calls[0][0])).toBe(DRAFTS);
  });

  it.each([
    ['a path separator', 'a/b'],
    ['a parent step', '..'],
    ['a backslash', 'a\\b'],
    ['a dot', 'a.b'],
    ['a non-string', 42],
  ])('rejects an idea id containing %s and writes nothing', async (_label, ideaId) => {
    const res = await fromIdea(idea({ ideaId, title: 'Fictional', content: 'Fictional text' }));
    expect(res.status).toBe(400);
    expect(writeFile).not.toHaveBeenCalled();
  });
});
