/**
 * Browser upload for Creative Collections (#2417 slice 2C; ruling D1).
 *
 * The file is sealed here, piece by piece, to the vault's public key before anything leaves
 * the artist's machine. Production receives ciphertext and a public header; the filename,
 * type, size and fingerprint travel only inside the sealed manifest.
 *
 * Resumable: the seal context (a non-extractable AES key and the header) is kept in this
 * browser's IndexedDB under a local fingerprint of the file. Dropping the same file again
 * after an interruption sends only the pieces production does not have. The local record is
 * removed once the upload is finished. Nothing about the file is sent anywhere else.
 *
 * Fetch is passed in (the admin page passes adminFetch), so this file needs no app imports.
 */
import { blobSource, createSealContext, fromBase64, sealOriginal, type SealContext } from './seal';

type Fetch = (path: string, init?: RequestInit) => Promise<Response>;

export interface ResumeRecord {
  collectionId: string;
  ctx: SealContext;
}

export interface ResumeStore {
  get(key: string): Promise<ResumeRecord | undefined>;
  put(key: string, rec: ResumeRecord): Promise<void>;
  delete(key: string): Promise<void>;
}

const BASE = '/api/admin/creative-field';

async function ok(r: Promise<Response>, what: string): Promise<Response> {
  const res = await r;
  if (!res.ok) {
    let msg = `${what} failed (${res.status})`;
    try {
      const j = await res.json();
      if (j?.error) msg = j.error;
    } catch {
      /* keep the plain message */
    }
    const e = new Error(msg) as Error & { status?: number };
    e.status = res.status;
    throw e;
  }
  return res;
}

/** Retry a transfer a few times on network trouble or a server hiccup; never on a refusal. */
async function withRetry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      return await fn();
    } catch (e) {
      const status = (e as { status?: number }).status;
      if ((status && status < 500) || n >= tries) throw e;
      await new Promise((r) => setTimeout(r, 400 * 2 ** n));
    }
  }
}

export function localFingerprint(file: { name: string; size: number; lastModified?: number }, collectionId: string): string {
  return `${collectionId}|${file.name}|${file.size}|${file.lastModified ?? 0}`;
}

export async function uploadOriginal(
  file: Blob & { name: string; lastModified?: number },
  collectionId: string,
  people: 'none' | 'consented',
  deps: { fetch: Fetch; store?: ResumeStore; onProgress?: (sent: number, total: number) => void },
): Promise<{ id: string; status: string }> {
  const keyRes = await (await ok(deps.fetch(`${BASE}/vault-key`), 'Reading the vault key')).json();
  const vaultPub = fromBase64(keyRes.publicKey);
  const fp = localFingerprint(file, collectionId);
  const saved = await deps.store?.get(fp);
  const ctx = saved?.ctx ?? (await createSealContext(vaultPub, file.size, { pieceSize: keyRes.pieceSize }));
  if (!saved) await deps.store?.put(fp, { collectionId, ctx });
  const id = ctx.header.id;

  const status = await (
    await ok(
      deps.fetch(`${BASE}/uploads`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ collectionId, header: ctx.header, people }),
      }),
      'Starting the upload',
    )
  ).json();
  if (status.status !== 'uploading') {
    await deps.store?.delete(fp);
    return { id, status: status.status };
  }
  const missing = new Set<number>(status.missing);
  const skip = new Set<number>();
  for (let i = 0; i < ctx.header.pieceCount; i++) if (!missing.has(i)) skip.add(i);
  let sent = skip.size;
  deps.onProgress?.(sent, ctx.header.pieceCount);

  const res = await sealOriginal(
    blobSource(file),
    vaultPub,
    async (i, sealed) => {
      await withRetry(() =>
        ok(deps.fetch(`${BASE}/uploads/${id}/pieces/${i}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: sealed.slice().buffer as ArrayBuffer }), 'Sending a piece'),
      );
      deps.onProgress?.(++sent, ctx.header.pieceCount);
    },
    { ctx, skip },
  );
  if (!status.manifest) {
    await withRetry(() =>
      ok(deps.fetch(`${BASE}/uploads/${id}/pieces/manifest`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: res.sealedManifest.slice().buffer as ArrayBuffer }), 'Sending the manifest'),
    );
  }
  const done = await (await ok(deps.fetch(`${BASE}/uploads/${id}`, { method: 'POST' }), 'Finishing the upload')).json();
  await deps.store?.delete(fp);
  return { id, status: done.status };
}

/** IndexedDB resume store (browser only). */
export function indexedDbResumeStore(): ResumeStore | undefined {
  if (typeof indexedDB === 'undefined') return undefined;
  const open = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('soullab-creative-uploads', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('uploads');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const r = fn(db.transaction('uploads', mode).objectStore('uploads'));
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  };
  return {
    get: (k) => tx('readonly', (s) => s.get(k)) as Promise<ResumeRecord | undefined>,
    put: async (k, rec) => void (await tx('readwrite', (s) => s.put(rec, k))),
    delete: async (k) => void (await tx('readwrite', (s) => s.delete(k))),
  };
}

