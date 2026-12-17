/**
 * Founder "Add to the Library": one file → POST, then PATCH to the chosen standing.
 * Existing files are left as they are. No network: the fetcher is a fake.
 */

jest.mock('@/lib/admin/adminFetch', () => ({ adminFetch: jest.fn() }));

import { addOne, ADDABLE_STANDINGS, MAX_BYTES, originInFile } from '../AddToLibrary';

const SOURCE = '00000000-0000-4000-8000-0000000005c1';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const file = (name = 'MAIA_OATH.md', text = '# Oath') => new File([text], name, { type: 'text/markdown' });

type Call = { path: string; init?: RequestInit };

function fakeFetcher(responses: Response[]) {
  const calls: Call[] = [];
  const fn = jest.fn(async (path: string, init?: RequestInit) => {
    calls.push({ path, init });
    const next = responses.shift();
    if (!next) throw new Error('unexpected call');
    return next;
  });
  return { fn, calls };
}

describe('addOne', () => {
  it('imports, then sets the chosen standing', async () => {
    const { fn, calls } = fakeFetcher([json(201, { status: 'imported', sourceId: SOURCE, extraction: 'extracted' }), json(200, { ok: true })]);
    await expect(addOne(file(), 'foundational', fn)).resolves.toEqual({ name: 'MAIA_OATH.md', kind: 'added', standing: 'foundational' });
    expect(calls[0].path).toBe('/api/admin/team-library');
    expect(calls[0].init?.method).toBe('POST');
    expect((calls[0].init?.body as FormData).get('file')).toBeInstanceOf(File);
    expect(calls[1].path).toBe(`/api/admin/team-library/${SOURCE}`);
    expect(calls[1].init?.method).toBe('PATCH');
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({ authority_state: 'foundational' });
  });

  it('adds into the chosen collection when one is given, and sends none otherwise (B6)', async () => {
    const C = '00000000-0000-4000-8000-00000000c011';
    const a = fakeFetcher([json(201, { status: 'imported', sourceId: SOURCE, extraction: 'extracted' })]);
    await addOne(file(), 'working', a.fn, C);
    expect((a.calls[0].init?.body as FormData).get('collectionId')).toBe(C);
    const b = fakeFetcher([json(201, { status: 'imported', sourceId: SOURCE, extraction: 'extracted' })]);
    await addOne(file(), 'working', b.fn);
    expect((b.calls[0].init?.body as FormData).get('collectionId')).toBeNull();
  });

  it('records the origin a file names on its opening lines, else the typed one, else none', async () => {
    const stamped = file('a.md', '> Origin: AIN Obsidian vault, 2025\n\n# Paper');
    expect(await originInFile(stamped)).toBe('AIN Obsidian vault, 2025');
    const a = fakeFetcher([json(201, { status: 'imported', sourceId: SOURCE, extraction: 'extracted' })]);
    await addOne(stamped, 'working', a.fn, undefined, 'typed');
    expect((a.calls[0].init?.body as FormData).get('origin')).toBe('AIN Obsidian vault, 2025');
    const b = fakeFetcher([json(201, { status: 'imported', sourceId: SOURCE, extraction: 'extracted' })]);
    await addOne(file(), 'working', b.fn, undefined, 'Soullab canon');
    expect((b.calls[0].init?.body as FormData).get('origin')).toBe('Soullab canon');
    const c = fakeFetcher([json(201, { status: 'imported', sourceId: SOURCE, extraction: 'extracted' })]);
    await addOne(file(), 'working', c.fn);
    expect((c.calls[0].init?.body as FormData).get('origin')).toBeNull();
  });

  it('makes no second call for Working, the default every import already has', async () => {
    const { fn, calls } = fakeFetcher([json(201, { status: 'imported', sourceId: SOURCE, extraction: 'extracted' })]);
    await expect(addOne(file(), 'working', fn)).resolves.toMatchObject({ kind: 'added', standing: 'working' });
    expect(calls).toHaveLength(1);
  });

  it('leaves a file already in the Library exactly as it is', async () => {
    const { fn, calls } = fakeFetcher([json(409, { status: 'duplicate', sourceId: SOURCE })]);
    await expect(addOne(file(), 'current', fn)).resolves.toEqual({ name: 'MAIA_OATH.md', kind: 'already' });
    expect(calls).toHaveLength(1);
  });

  it('reports the server refusal plainly and sets nothing', async () => {
    const { fn, calls } = fakeFetcher([json(403, { error: 'Only the founder imports into the Team Library.' })]);
    await expect(addOne(file(), 'current', fn)).resolves.toEqual({
      name: 'MAIA_OATH.md',
      kind: 'failed',
      note: 'Only the founder imports into the Team Library.',
    });
    expect(calls).toHaveLength(1);
  });

  it('says so when the file landed but the standing could not be set', async () => {
    const { fn } = fakeFetcher([json(201, { sourceId: SOURCE, extraction: 'extracted' }), json(500, { error: 'Could not change authority' })]);
    await expect(addOne(file(), 'current', fn)).resolves.toEqual({
      name: 'MAIA_OATH.md',
      kind: 'added_working',
      note: 'Could not change authority',
    });
  });

  it('refuses empty files before any call', async () => {
    const { fn, calls } = fakeFetcher([]);
    await expect(addOne(file('empty.md', ''), 'current', fn)).resolves.toMatchObject({ kind: 'failed' });
    expect(calls).toHaveLength(0);
  });

  it('says so when the file has no readable text', async () => {
    const { fn } = fakeFetcher([
      json(201, { sourceId: SOURCE, extraction: 'failed', notice: 'No text could be read from this PDF.' }),
      json(200, { ok: true }),
    ]);
    await expect(addOne(file('scan.pdf', 'x'), 'current', fn)).resolves.toEqual({
      name: 'scan.pdf',
      kind: 'added',
      standing: 'current',
      note: 'No text could be read from this PDF.',
    });
  });

  it('refuses files over the server limit of 25 MB before any call', async () => {
    expect(MAX_BYTES).toBe(25 * 1024 * 1024);
    const { fn, calls } = fakeFetcher([]);
    const big = file('big.md', 'x');
    Object.defineProperty(big, 'size', { value: MAX_BYTES + 1 });
    await expect(addOne(big, 'current', fn)).resolves.toMatchObject({ kind: 'failed', note: 'This file is larger than 25 MB.' });
    expect(calls).toHaveLength(0);
  });

  it('reports an unreachable Library without throwing', async () => {
    const fn = jest.fn(async () => { throw new Error('offline'); });
    await expect(addOne(file(), 'current', fn)).resolves.toMatchObject({ kind: 'failed' });
  });

  it('keeps it Working and says so when no source id comes back', async () => {
    const { fn, calls } = fakeFetcher([json(201, { extraction: 'extracted' })]);
    await expect(addOne(file(), 'current', fn)).resolves.toMatchObject({ kind: 'added_working' });
    expect(calls).toHaveLength(1);
  });

  it('never offers Superseded, which needs a named successor', () => {
    expect(ADDABLE_STANDINGS.map((s) => s.value)).not.toContain('superseded');
  });
});
