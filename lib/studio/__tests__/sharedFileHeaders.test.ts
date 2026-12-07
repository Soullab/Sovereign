/**
 * #1819: a file served through a share link never runs as a page on the app's origin.
 * Handler level, database and storage mocked, fictional data.
 */
import { NextRequest } from 'next/server';

const TOKEN = 'a'.repeat(64);
let stored: Record<string, unknown> = {};

jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  default: {
    query: async (sql: string) =>
      /FROM practitioner_file_shares s/.test(sql) ? { rows: [stored] } : { rows: [] },
  },
}));
jest.mock('fs/promises', () => ({ readFile: async () => Buffer.from('<script>fictional()</script>') }));
jest.mock('fs', () => ({ existsSync: () => true }));

const base = {
  id: 'share-fictional', file_id: 'file-fictional', is_active: true, file_status: 'active',
  expires_at: null, storage_path: 'p/f.bin', size_bytes: 29,
};

async function open(shareType: string, mime: string, name = 'notes.html') {
  stored = { ...base, share_type: shareType, mime_type: mime, original_name: name };
  const { GET } = await import('@/app/api/shared/file/[token]/route');
  return GET(new NextRequest(`http://localhost/api/shared/file/${TOKEN}`), { params: Promise.resolve({ token: TOKEN }) });
}

describe('shared file headers', () => {
  it.each(['text/html', 'image/svg+xml', 'application/xhtml+xml', 'text/xml', 'application/javascript'])(
    'a "view" share of %s downloads as an opaque attachment',
    async (mime) => {
      const res = await open('view', mime);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/octet-stream');
      expect(res.headers.get('content-disposition')).toMatch(/^attachment;/);
    },
  );

  it('a "view" share of a PDF or image still shows inline', async () => {
    for (const mime of ['application/pdf', 'image/png']) {
      const res = await open('view', mime, 'page.pdf');
      expect(res.headers.get('content-type')).toBe(mime);
      expect(res.headers.get('content-disposition')).toMatch(/^inline;/);
    }
  });

  it('every response is sandboxed and not sniffed', async () => {
    const res = await open('download', 'image/png');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toMatch(/^sandbox;/);
  });

  it('the stored name cannot change the header', async () => {
    const name = 'a"b\r\nX-Injected: 1 – é.pdf';
    const res = await open('download', 'application/pdf', name);
    const cd = res.headers.get('content-disposition') ?? '';
    expect(cd).not.toMatch(/[\r\n]/);
    expect(decodeURIComponent(cd.split("UTF-8''")[1])).toBe(name);
    expect(res.headers.get('x-injected')).toBeNull();
  });
});
