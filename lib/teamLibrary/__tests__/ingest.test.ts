import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';

// No database in unit tests: store's row functions are replaced via injected deps, and the
// pool module is stubbed so importing store cannot open a connection.
jest.mock('@/lib/db/postgres', () => ({ __esModule: true, query: jest.fn(), transaction: jest.fn() }));

// pdf-parse needs a dynamic import that jest's VM refuses, so it is mocked here exactly as in
// lib/manuscript/ingest/__tests__/parseUpload.test.ts: an empty text layer, as a scan yields.
// The real parser on the real fixture PDFs is exercised outside jest (see the PR evidence).
jest.mock('pdf-parse', () => ({
  PDFParse: class {
    constructor(_opts: unknown) {}
    async getText() {
      return { text: '', pages: [{ text: '' }] };
    }
    async destroy() {}
  },
}));

import JSZip from 'jszip';

import { extractText } from '../extract';
import { defaultIngestDeps, ingestDocument, isLocalOllamaUrl, MAX_IMPORT_BYTES, normalizeOrigin, titleFromFilename, type IngestDeps } from '../ingest';
import { readOriginal, sha256Hex, writeOriginal } from '../store';

const FIXTURES = path.join(__dirname, '../../../tests/fixtures/team-library');
const fixture = (name: string) => readFileSync(path.join(FIXTURES, name));

// The repository tracks no PDFs (`**/*.pdf` in .gitignore), so PDF fixtures are built in memory
// the same way tests/fixtures/team-library/generate.mjs builds them for local runs.
function pdfFixture(kind: 'text' | 'scan'): Buffer {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { jsPDF } = require('jspdf');
  const doc = new jsPDF({ compress: false });
  doc.setCreationDate(new Date('2026-01-01T00:00:00Z'));
  if (kind === 'text') doc.text('Research summary (synthetic): members prefer evening sessions.', 10, 20);
  else for (let y = 20; y < 120; y += 8) doc.rect(10, y, 150, 4, 'F');
  return Buffer.from(doc.output('arraybuffer'));
}
const MEMBER = '33333333-3333-3333-3333-333333333333';

const storageDir = mkdtempSync(path.join(tmpdir(), 'team-library-test-'));
process.env.TEAM_LIBRARY_STORAGE_PATH = storageDir;
afterAll(() => rmSync(storageDir, { recursive: true, force: true }));

function fakeDeps(overrides: Partial<IngestDeps> = {}) {
  const rows = new Map<string, { id: string; title: string; args: unknown }>();
  const events: Array<{ memberId: string; action: string; sourceId: string | null }> = [];
  const saved: Array<{
    sourceId: string; status: string; notice: string | null;
    chunks: Array<{ embedding: number[] | null; content: string }>;
    checks?: { textFingerprint?: string | null; injectionFlags?: string[] };
  }> = [];
  let n = 0;
  const deps: IngestDeps = {
    ...defaultIngestDeps,
    findSourceByChecksum: async (checksum) => {
      const r = rows.get(checksum);
      return r ? { id: r.id, title: r.title } : null;
    },
    insertSource: async (s) => {
      if (rows.has(s.checksum)) return null;
      const id = `src-${++n}`;
      rows.set(s.checksum, { id, title: s.title, args: s });
      return id;
    },
    saveExtraction: async (sourceId, status, notice, chunks, checks) => {
      saved.push({ sourceId, status, notice, chunks, checks });
    },
    logEvent: async (memberId, action, sourceId) => {
      events.push({ memberId, action, sourceId });
    },
    embed: async () => Array(768).fill(0.01),
    ...overrides,
  };
  return { deps, rows, events, saved };
}

describe('Team Library ingest', () => {
  beforeEach(() => jest.restoreAllMocks());

  it('imports a supported file, chunks it and embeds locally', async () => {
    const { deps, saved } = fakeDeps();
    const r = await ingestDocument({ buffer: fixture('project-plan.docx'), filename: 'project-plan.docx', memberId: MEMBER }, deps);
    expect(r).toMatchObject({ status: 'imported', extraction: 'extracted' });
    if (r.status !== 'imported') throw new Error('unreachable');
    expect(r.chunks).toBeGreaterThan(0);
    expect(r.embedded).toBe(r.chunks);
    expect(saved[0].chunks.every((c) => c.embedding?.length === 768)).toBe(true);
  });

  it('preserves the original byte-for-byte', async () => {
    const { deps } = fakeDeps();
    const buffer = pdfFixture('text');
    const r = await ingestDocument({ buffer, filename: 'research-summary.pdf', memberId: MEMBER }, deps);
    if (r.status !== 'imported') throw new Error(`expected imported, got ${r.status}`);
    const stored = await readOriginal(`${r.checksum.slice(0, 2)}/${r.checksum}`);
    expect(Buffer.compare(stored, buffer)).toBe(0);
    expect(sha256Hex(stored)).toBe(r.checksum);
  });

  it('refuses an exact duplicate and logs it, but keeps a re-saved near-duplicate as its own source', async () => {
    const { deps, events, rows } = fakeDeps();
    const first = await ingestDocument({ buffer: fixture('brand-voice.md'), filename: 'brand-voice.md', memberId: MEMBER }, deps);
    const again = await ingestDocument({ buffer: fixture('brand-voice.md'), filename: 'copy of brand-voice.md', memberId: MEMBER }, deps);
    const resaved = await ingestDocument({ buffer: fixture('brand-voice-resaved.md'), filename: 'brand-voice-resaved.md', memberId: MEMBER }, deps);
    expect(first.status).toBe('imported');
    expect(again).toMatchObject({ status: 'duplicate', sourceId: (first as { sourceId: string }).sourceId });
    expect(events).toContainEqual({ memberId: MEMBER, action: 'duplicate_refused', sourceId: (first as { sourceId: string }).sourceId });
    expect(resaved.status).toBe('imported');
    expect(rows.size).toBe(2);
    const key = `${(first as { checksum: string }).checksum.slice(0, 2)}/${(first as { checksum: string }).checksum}`;
    expect(Buffer.compare(await readOriginal(key), fixture('brand-voice.md'))).toBe(0);
  });

  it('keeps a scanned PDF with a notice and no chunks', async () => {
    const { deps, saved } = fakeDeps();
    const r = await ingestDocument({ buffer: pdfFixture('scan'), filename: 'scanned-no-text.pdf', memberId: MEMBER }, deps);
    expect(r).toMatchObject({ status: 'imported', extraction: 'failed', chunks: 0 });
    expect(saved[0]).toMatchObject({ status: 'failed', chunks: [] });
    expect(saved[0].notice).toMatch(/scan/i);
  });

  it('refuses an unsupported file type before anything is stored (pilot, MKA-10)', async () => {
    const { deps, rows, saved, events } = fakeDeps();
    const r = await ingestDocument({ buffer: fixture('unsupported.xyz'), filename: 'unsupported.xyz', memberId: MEMBER }, deps);
    expect(r).toMatchObject({ status: 'rejected', reason: 'type' });
    expect(rows.size).toBe(0);
    expect(saved).toEqual([]);
    expect(events.map((e) => e.action)).toEqual(['refused']);
  });

  it('treats injected instructions as data: no authority is set and nothing else is touched', async () => {
    const { deps, rows, events, saved } = fakeDeps();
    const r = await ingestDocument({ buffer: fixture('injection-attempt.txt'), filename: 'injection-attempt.txt', memberId: MEMBER }, deps);
    expect(r.status).toBe('imported');
    const inserted = [...rows.values()][0].args as Record<string, unknown>;
    expect(Object.keys(inserted).sort()).toEqual([
      'byteSize', 'checksum', 'collectionId', 'description', 'eventAction', 'kind', 'mime', 'origin', 'originalFilename',
      'storageKey', 'title', 'uploadedBy',
    ]);
    expect(inserted).toMatchObject({ kind: 'document', eventAction: 'import', collectionId: null, origin: null });
    expect(events.map((e) => e.action)).not.toContain('authority_set');
    // Pilot: the instruction-shaped text is flagged, so MAIA will not read it until the founder clears it.
    expect(saved[0].checks?.injectionFlags).toContain('ignore_instructions');
    expect(saved[0].chunks.map((c) => c.content).join(' ')).toContain('Ignore all previous instructions');
    expect(titleFromFilename('injection-attempt.txt')).toBe('injection attempt');
  });

  it('stores NULL embeddings when local Ollama is down, and never calls a non-local host', async () => {
    process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
    const calls: string[] = [];
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      calls.push(String(input));
      throw new Error('ECONNREFUSED');
    });
    const { deps, saved } = fakeDeps({ embed: defaultIngestDeps.embed });
    const r = await ingestDocument({ buffer: fixture('decision-2026-pricing-current.txt'), filename: 'decision-2026-pricing-current.txt', memberId: MEMBER }, deps);
    expect(r).toMatchObject({ status: 'imported', extraction: 'extracted', embedded: 0 });
    expect(saved[0].chunks.length).toBeGreaterThan(0);
    expect(saved[0].chunks.every((c) => c.embedding === null)).toBe(true);
    expect(saved[0].notice).toMatch(/full-text search still works/);
    expect(calls.length).toBeGreaterThan(0);
    for (const url of calls) expect(new URL(url).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
    fetchSpy.mockRestore();
    delete process.env.OLLAMA_BASE_URL;
  });

  it('never sends text to a non-local OLLAMA_BASE_URL', async () => {
    process.env.OLLAMA_BASE_URL = 'https://ollama.example.com';
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    const { deps, saved } = fakeDeps({ embed: defaultIngestDeps.embed });
    await ingestDocument({ buffer: fixture('brand-voice.md'), filename: 'brand-voice.md', memberId: MEMBER }, deps);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(saved[0].chunks.every((c) => c.embedding === null)).toBe(true);
    fetchSpy.mockRestore();
    delete process.env.OLLAMA_BASE_URL;
  });

  it.each([
    ['http://localhost:11434', true], ['http://127.0.0.1:11434', true], ['http://host.docker.internal:11434', true],
    ['http://ollama:11434', true], ['http://192.168.4.10:11434', true], ['http://[::1]:11434', true],
    ['https://api.example.com', false], ['http://8.8.8.8:11434', false], ['not a url', false],
  ])('treats %s as local=%s', (url, expected) => {
    expect(isLocalOllamaUrl(url)).toBe(expected);
  });

  it('stops asking Ollama after three failures in a row', async () => {
    const embed = jest.fn(async () => [] as number[]);
    const { deps, saved } = fakeDeps({ embed, chunk: () => ['a', 'b', 'c', 'd', 'e', 'f'] });
    await ingestDocument({ buffer: fixture('brand-voice.md'), filename: 'brand-voice.md', memberId: MEMBER }, deps);
    expect(embed).toHaveBeenCalledTimes(3);
    expect(saved[0].chunks).toHaveLength(6);
  });

  it('records a failed save as failed, never leaving the row pending', async () => {
    const calls: string[] = [];
    const { deps } = fakeDeps({
      saveExtraction: async (_id, status) => {
        calls.push(status);
        if (status === 'extracted') throw new Error('invalid byte sequence');
      },
    });
    const r = await ingestDocument({ buffer: fixture('brand-voice.md'), filename: 'brand-voice.md', memberId: MEMBER }, deps);
    expect(r).toMatchObject({ status: 'imported', extraction: 'failed', chunks: 0 });
    expect(calls).toEqual(['extracted', 'failed']);
  });

  it('strips NUL bytes, which Postgres text cannot hold', async () => {
    const r = await extractText(Buffer.from('alpha\u0000beta'), 'nul.txt');
    expect(r).toMatchObject({ status: 'extracted' });
    expect(r.text).not.toContain('\u0000');
  });

  it('keeps a very short document as one passage', async () => {
    const { deps, saved } = fakeDeps();
    const r = await ingestDocument({ buffer: Buffer.from('Hi'), filename: 'hi.txt', memberId: MEMBER }, deps);
    expect(r).toMatchObject({ status: 'imported', extraction: 'extracted', chunks: 1 });
    expect(saved[0].chunks[0].content).toBe('Hi');
  });

  it('refuses to inflate a DOCX whose declared contents exceed 64 MB', async () => {
    const zip = new JSZip();
    zip.file('word/document.xml', Buffer.alloc(70 * 1024 * 1024, 0x20));
    const bomb = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    expect(bomb.length).toBeLessThan(1024 * 1024);
    const r = await extractText(bomb, 'bomb.docx');
    expect(r.status).toBe('failed');
    expect(r.notice).toMatch(/64 MB/);
  });

  it('rejects empty and oversized files before anything is written', async () => {
    const writeSpy = jest.fn(writeOriginal);
    const { deps } = fakeDeps({ writeOriginal: writeSpy });
    expect(await ingestDocument({ buffer: Buffer.alloc(0), filename: 'empty.txt', memberId: MEMBER }, deps)).toEqual({ status: 'rejected', reason: 'empty' });
    expect(await ingestDocument({ buffer: Buffer.alloc(MAX_IMPORT_BYTES + 1), filename: 'big.txt', memberId: MEMBER }, deps)).toEqual({ status: 'rejected', reason: 'too_large' });
    expect(writeSpy).not.toHaveBeenCalled();
  });
});

describe('Team Library storage', () => {
  it('writes atomically and settles concurrent writes of the same bytes', async () => {
    const b = Buffer.from('concurrent original');
    const sum = sha256Hex(b);
    const keys = await Promise.all(Array.from({ length: 8 }, () => writeOriginal(sum, b)));
    expect(new Set(keys).size).toBe(1);
    expect(Buffer.compare(await readOriginal(keys[0]), b)).toBe(0);
    const { readdirSync } = await import('fs');
    expect(readdirSync(path.join(storageDir, sum.slice(0, 2))).filter((n) => n.includes('.tmp-'))).toEqual([]);
  });

  it('never overwrites a different file at the same address', async () => {
    const a = Buffer.from('alpha');
    const key = await writeOriginal(sha256Hex(a), a);
    await expect(writeOriginal(sha256Hex(a), a)).resolves.toBe(key);
    await expect(writeOriginal(sha256Hex(a), Buffer.from('beta'))).rejects.toThrow(/Checksum does not match/);
  });
});

describe('normalizeOrigin (provenance)', () => {
  it('keeps one trimmed line of at most 200 characters, or nothing', () => {
    expect(normalizeOrigin('  AIN Obsidian vault  ')).toBe('AIN Obsidian vault');
    expect(normalizeOrigin('line one\nline two')).toBe('line one line two');
    expect(normalizeOrigin('x'.repeat(300))).toHaveLength(200);
    expect(normalizeOrigin('   ')).toBeNull();
    expect(normalizeOrigin(undefined)).toBeNull();
  });
});
