/**
 * WS beta case study 2026-12-13, blocker 2: "I already have pages" at the College Essay door made an ordinary Work with no
 * program. The import now carries the program the member's own link chose, and nothing else the member did not choose.
 */
import { carryImportIntoWork, importCarryPatch } from '@/lib/writersStudio/importCarry';

const json = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

function fakeFetch(patchStatus = 200) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = jest.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (!init) return json(200, { works: [
      { id: 'work-other', expressions: [{ expressionId: 'm-other' }] },
      { id: 'work-new', expressions: [{ expressionId: 'm-new' }] },
    ] });
    return json(patchStatus, patchStatus === 403 ? { error: 'age_attestation_required' } : {});
  });
  return { fn, calls };
}

describe('import carry', () => {
  it('an import at the College Essay door joins that program, on the Work holding the new manuscript', async () => {
    const { fn, calls } = fakeFetch();
    await carryImportIntoWork(fn, 'm-new', null, { programId: 'college-essay', revisionsPausedConfirmed: true });
    const patch = calls.find((c) => c.init?.method === 'PATCH')!;
    expect(patch.url).toBe('/api/sovereign/living-works/work-new');
    expect(JSON.parse(String(patch.init!.body))).toEqual({ studioPath: 'college-essay', maiaRevisionsPaused: true });
  });

  it('carries the held spark and the program together; an unticked setting is not sent (F19)', async () => {
    const { fn, calls } = fakeFetch();
    await carryImportIntoWork(fn, 'm-new', 'A letter to my grandmother', { programId: 'college-essay', revisionsPausedConfirmed: false });
    const body = JSON.parse(String(calls.find((c) => c.init?.method === 'PATCH')!.init!.body));
    expect(body).toEqual({ purpose: 'A letter to my grandmother', studioPath: 'college-essay' });
    expect(body).not.toHaveProperty('maiaRevisionsPaused');
  });

  it('an ordinary import with nothing held sends nothing', async () => {
    const { fn } = fakeFetch();
    await carryImportIntoWork(fn, 'm-new', null, { programId: null, revisionsPausedConfirmed: true });
    expect(fn).not.toHaveBeenCalled();
    expect(importCarryPatch(null, { programId: null, revisionsPausedConfirmed: true })).toBeNull();
  });

  it('pages kept as ordinary writing carry only the spark, never the program or its setting', () => {
    expect(importCarryPatch('My spark', { programId: null, revisionsPausedConfirmed: true })).toEqual({ purpose: 'My spark' });
  });

  it('a server refusal (age attestation, #1900) is surfaced, never swallowed', async () => {
    const { fn } = fakeFetch(403);
    await expect(carryImportIntoWork(fn, 'm-new', null, { programId: 'college-essay', revisionsPausedConfirmed: true })).rejects.toThrow('import carry:403');
  });

  it('the Home controller uses it with the program from the visit’s own link', () => {
    const src = require('fs').readFileSync(require('path').join(process.cwd(), 'app/dev/writers-studio-pc3-live/P4R1HomeController.tsx'), 'utf-8');
    expect(src).toMatch(/carryImportIntoWork\(apiFetch, manuscriptId, spark, \{ programId: importPath, revisionsPausedConfirmed \}, pendingSparkFromOpening\.current, form\)/);
    expect(src).toMatch(/const importPath = studioPath && importInProgram \? studioPath\.id : null/);
    // The member sees the program and its recommended setting on the import page; nothing joins unseen.
    expect(src).toMatch(/data-import-program=\{studioPath\.id\}/);
    expect(src).toMatch(/data-import-program-keep/);
    expect(src).toMatch(/recommendedCopy\.maiaRevisionsPaused\.label/);
  });
});
