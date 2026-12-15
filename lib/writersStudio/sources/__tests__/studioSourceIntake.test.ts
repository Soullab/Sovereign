/**
 * Encrypted Sources intake: what it promises, each with a check that fails if the promise is broken.
 * Real cipher (local-test key) and a real vault in a temp folder; only the database is a recorder.
 * All files are invented.
 */
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const calls: Array<{ sql: string; params: unknown[] }> = [];
let failInsert = false;
let rowsFor: (sql: string) => unknown[] = () => [];

jest.mock('@/lib/db/postgres', () => ({
  query: jest.fn(async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    if (failInsert && /INSERT INTO workbench_uploads/.test(sql)) throw new Error('insert failed');
    return { rows: rowsFor(sql) };
  }),
  transaction: jest.fn(async (fn: (c: { query: (s: string, p: unknown[]) => Promise<unknown> }) => Promise<unknown>) =>
    fn({ query: async (sql: string, params: unknown[]) => { calls.push({ sql, params }); return { rows: [] }; } })),
}));
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: jest.fn(async () => MEMBER),
}));

import {
  acceptStudioSource,
  eraseStudioSourceBytes,
  openStudioSource,
  StudioSourceRefused,
} from '../intake';
import { receiveStudioSource } from '../receive';
import { clearSourceKeyAuthorityCachesForTests } from '@/lib/manuscript/source/sourceKeyAuthority';

const MEMBER = '11111111-1111-4111-8111-111111111111';
const OTHER = '33333333-3333-4333-8333-333333333333';
const SECRET = 'FICTIONAL-NOTEBOOK-LINE the lighthouse keeper kept a second ledger';
const TEXT = Buffer.from(`${SECRET}\nsecond line`, 'utf8');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(SECRET)]);

let vault: string;

function allVaultFiles(dir = vault): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? allVaultFiles(p) : [p];
  });
}
const insertCall = () => calls.find((c) => /INSERT INTO workbench_uploads/.test(c.sql));

beforeEach(() => {
  vault = mkdtempSync(path.join(tmpdir(), 'studio-sources-'));
  process.env.FILE_STORAGE_PATH = vault;
  process.env.WRITER_SOURCE_KEY_PROVIDER = 'local-test';
  process.env.WRITER_SOURCE_KEK_ID = 'source-k1';
  process.env.WRITER_SOURCE_KEK = Buffer.alloc(32, 0x11).toString('base64');
  clearSourceKeyAuthorityCachesForTests();
  calls.length = 0;
  failInsert = false;
  rowsFor = () => [];
});
afterEach(() => rmSync(vault, { recursive: true, force: true }));

describe('accepting a Source', () => {
  it.each([['notes.txt', TEXT], ['page.png', PNG]])('%s lands only as ciphertext, and the row holds no plaintext', async (name, bytes) => {
    const source = await acceptStudioSource({ memberId: MEMBER, sanctuary: false, name, bytes });
    const files = allVaultFiles();
    expect(files).toHaveLength(1);
    expect(path.relative(vault, files[0])).toBe(`studio-sources/${source.id}.source.enc`);
    for (const f of files) expect(readFileSync(f).includes(Buffer.from('lighthouse keeper'))).toBe(false);
    const params = JSON.stringify(insertCall()?.params);
    expect(params).not.toContain('lighthouse keeper');
    expect(insertCall()?.params[5]).toBe(`studio-sources/${source.id}.source.enc`);
  });

  it('opens again, byte for byte, for its owner', async () => {
    const source = await acceptStudioSource({ memberId: MEMBER, sanctuary: false, name: 'page.png', bytes: PNG });
    const p = insertCall()!.params;
    const opened = await openStudioSource({
      id: source.id, arranger_id: MEMBER, storage_path: p[5] as string, source_envelope: JSON.parse(p[7] as string),
    });
    expect(opened.equals(PNG)).toBe(true);
  });

  it('refuses to open for another member, or under another Source id', async () => {
    const source = await acceptStudioSource({ memberId: MEMBER, sanctuary: false, name: 'notes.txt', bytes: TEXT });
    const p = insertCall()!.params;
    const envelope = JSON.parse(p[7] as string);
    await expect(openStudioSource({ id: source.id, arranger_id: OTHER, storage_path: p[5] as string, source_envelope: envelope }))
      .rejects.toThrow('studio_source_decryption_refused');
    await expect(openStudioSource({ id: '44444444-4444-4444-8444-444444444444', arranger_id: MEMBER, storage_path: p[5] as string, source_envelope: envelope }))
      .rejects.toThrow('studio_source_decryption_refused');
  });

  it('leaves no ciphertext behind when the row cannot be written', async () => {
    failInsert = true;
    await expect(acceptStudioSource({ memberId: MEMBER, sanctuary: false, name: 'notes.txt', bytes: TEXT })).rejects.toThrow('insert failed');
    expect(allVaultFiles()).toEqual([]);
  });
});

describe('refusals happen before anything is kept', () => {
  const refused = async (input: Partial<Parameters<typeof acceptStudioSource>[0]>, reason: string) => {
    await expect(acceptStudioSource({ memberId: MEMBER, sanctuary: false, name: 'notes.txt', bytes: TEXT, ...input }))
      .rejects.toEqual(new StudioSourceRefused(reason as never));
    expect(allVaultFiles()).toEqual([]);
    expect(calls).toEqual([]);
  };
  it('Sanctuary', () => refused({ sanctuary: true }, 'sanctuary'));
  it('no key provider', () => { delete process.env.WRITER_SOURCE_KEY_PROVIDER; return refused({}, 'not_configured'); });
  it('a kind of file not on the list', () => refused({ name: 'tool.exe' }, 'unsupported_type'));
  it('a file whose contents do not match its name', () => refused({ name: 'photo.png', bytes: TEXT }, 'content_mismatch'));
  it('an empty file', () => refused({ bytes: Buffer.alloc(0) }, 'empty'));
  it('a name with no extension, even one spelled like a type', () => refused({ name: 'txt' }, 'unsupported_type'));
});

describe('names', () => {
  it('bidirectional overrides are removed, so a name cannot disguise itself', async () => {
    const s = await acceptStudioSource({ memberId: MEMBER, sanctuary: false, name: 'invoice\u202Etxt.md', bytes: TEXT });
    expect(s.originalName).toBe('invoicetxt.md');
  });
});

async function formRequest(bytes: Buffer, name: string): Promise<Request> {
  const form = new FormData();
  form.append('file', new File([bytes], name));
  const encoded = new Response(form);
  const body = Buffer.from(await encoded.arrayBuffer());
  return new Request('http://localhost/api/writers-studio/sources', {
    method: 'POST', body,
    headers: { 'x-maia-sanctuary': 'false', 'content-type': encoded.headers.get('content-type')!, 'content-length': String(body.length) },
  });
}

describe('the request side', () => {
  const trap = (headers: Record<string, string>) => {
    const boom = () => { throw new Error('the request body was read'); };
    return { headers: new Headers(headers), formData: boom, arrayBuffer: boom, text: boom, json: boom } as unknown as Request;
  };
  it('refuses a Sanctuary upload without reading the body', async () => {
    const res = await receiveStudioSource(trap({ 'x-maia-sanctuary': 'true' }), MEMBER);
    expect(res.status).toBe(423);
    expect(calls).toEqual([]);
  });
  it('asks for a posture when none is stated, without reading the body', async () => {
    expect((await receiveStudioSource(trap({}), MEMBER)).status).toBe(428);
  });
  it('refuses a body of undeclared length (chunked) without reading it', async () => {
    const res = await receiveStudioSource(trap({ 'x-maia-sanctuary': 'false' }), MEMBER);
    expect(res.status).toBe(411);
    expect(allVaultFiles()).toEqual([]);
  });
  it('accepts an ordinary upload end to end', async () => {
    const res = await receiveStudioSource(await formRequest(PNG, 'page.png'), MEMBER);
    expect(res.status).toBe(201);
    expect(allVaultFiles()).toHaveLength(1);
  });
});

describe('deleting a Source', () => {
  it('erases the sealed original before the row that holds its key', async () => {
    const source = await acceptStudioSource({ memberId: MEMBER, sanctuary: false, name: 'notes.txt', bytes: TEXT });
    const ref = insertCall()!.params[5] as string;
    rowsFor = (sql) => (/SELECT id, storage_path/.test(sql) ? [{ id: source.id, storage_path: ref, encrypted: true }] : []);
    calls.length = 0;
    const { DELETE } = await import('@/app/api/writers-studio/sources/[id]/route');
    const res = await DELETE({} as never, { params: Promise.resolve({ id: source.id }) });
    expect(res.status).toBe(200);
    expect(existsSync(path.join(vault, ref))).toBe(false);
    expect(calls.some((c) => /DELETE FROM workbench_uploads/.test(c.sql))).toBe(true);
  });

  it('keeps the row when the original cannot be erased, so no key is lost before its ciphertext', async () => {
    rowsFor = (sql) => (/SELECT id, storage_path/.test(sql) ? [{ id: 'x', storage_path: 'elsewhere/x.source.enc', encrypted: true }] : []);
    const { DELETE } = await import('@/app/api/writers-studio/sources/[id]/route');
    const res = await DELETE({} as never, { params: Promise.resolve({ id: 'x' }) });
    expect(res.status).toBe(500);
    expect(calls.some((c) => /DELETE FROM workbench_uploads/.test(c.sql))).toBe(false);
  });

  it('erasure refuses any path outside the Sources namespace', async () => {
    mkdirSync(path.join(vault, 'manuscript-sources'), { recursive: true });
    writeFileSync(path.join(vault, 'manuscript-sources', 'm.source.enc'), 'x');
    await expect(eraseStudioSourceBytes('manuscript-sources/m.source.enc')).rejects.toThrow('studio_source_ref_refused');
    expect(existsSync(path.join(vault, 'manuscript-sources', 'm.source.enc'))).toBe(true);
  });
});

describe('the founder workbench leaves sealed Sources alone', () => {
  it('its edit and delete find no sealed row, so they write no plaintext copy and strand no ciphertext', () => {
    const src = readFileSync(path.join(process.cwd(), 'app/api/book-studio/workbench/uploads/[id]/route.ts'), 'utf8');
    const lookups = src.match(/FROM workbench_uploads WHERE id = \$1 AND arranger_id = \$2[^`]*`/g) ?? [];
    expect(lookups.length).toBeGreaterThanOrEqual(2);
    for (const q of lookups) expect(q).toContain('source_envelope IS NULL');
    expect(src.indexOf('source_envelope IS NULL')).toBeLessThan(src.indexOf('writeReviewed('));
  });
});

describe('serving a Source', () => {
  it('runs nothing it serves, and downloads documents rather than opening them in the app', () => {
    const src = readFileSync(path.join(process.cwd(), 'app/api/writers-studio/sources/[id]/file/route.ts'), 'utf8');
    expect(src).toContain("'Content-Security-Policy': \"sandbox;");
    expect(src).toMatch(/'inline' : 'attachment'/);
  });
});
