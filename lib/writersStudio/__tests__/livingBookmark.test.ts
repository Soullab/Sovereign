import {
  saveLivingBookmark, loadLivingBookmark, bookmarkRestorePlan, clearLivingBookmarks, bookmarkKey,
  BOOKMARK_PREFIX, BOOKMARK_TTL_MS, BOOKMARK_MAX_PER_ACCOUNT, type BookmarkStorage,
} from '../livingBookmark';

function memoryStorage(seed: Record<string, string> = {}): BookmarkStorage & { dump(): Record<string, string> } {
  const m = new Map(Object.entries(seed));
  return {
    get length() { return m.size; },
    key: (i: number) => Array.from(m.keys())[i] ?? null,
    getItem: (k: string) => (m.has(k) ? (m.get(k) as string) : null),
    setItem: (k: string, v: string) => { m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); },
    dump: () => Object.fromEntries(m),
  };
}

const T0 = Date.UTC(2026, 11, 6, 9, 0, 0);
const place = { caretStart: 120, caretEnd: 120, scrollTop: 840, bodyLength: 3000 };

describe('the Living Bookmark (Unit 3, founder 2026-12-06)', () => {
  it('keeps where the writer was and gives it back', () => {
    const s = memoryStorage();
    expect(saveLivingBookmark('m1', 'w1', 's1', place, T0, s)).toBe(true);
    expect(loadLivingBookmark('m1', 'w1', 's1', T0 + 1000, s)).toEqual({ ...place, savedAt: T0 });
  });

  it('⛔ stores no text: only five numbers, whatever the caller hands it', () => {
    const s = memoryStorage();
    const words = 'She walked to the harbour before light.';
    saveLivingBookmark('m1', 'w1', 's1', { ...place, text: words, excerpt: words } as typeof place, T0, s);
    const stored = Object.values(s.dump());
    expect(stored).toHaveLength(1);
    expect(stored[0]).not.toContain('harbour');
    expect(Object.keys(JSON.parse(stored[0])).sort()).toEqual(['bodyLength', 'caretEnd', 'caretStart', 'savedAt', 'scrollTop']);
    for (const v of Object.values(JSON.parse(stored[0]))) expect(typeof v).toBe('number');
  });

  it('⛔ keeps nothing when the account is unknown', () => {
    const s = memoryStorage();
    expect(saveLivingBookmark(null, 'w1', 's1', place, T0, s)).toBe(false);
    expect(saveLivingBookmark('', 'w1', 's1', place, T0, s)).toBe(false);
    expect(s.length).toBe(0);
    expect(loadLivingBookmark(null, 'w1', 's1', T0, s)).toBeNull();
  });

  it('⛔ one account never reads another\'s place, and the other\'s entries leave the device when this one writes', () => {
    const s = memoryStorage();
    saveLivingBookmark('m1', 'w1', 's1', place, T0, s);
    expect(loadLivingBookmark('m2', 'w1', 's1', T0, s)).toBeNull();
    saveLivingBookmark('m2', 'w1', 's1', { ...place, scrollTop: 10 }, T0, s);
    expect(Object.keys(s.dump())).toEqual([bookmarkKey('m2', 'w1', 's1')]);
  });

  it('forgets after thirty days', () => {
    const s = memoryStorage();
    saveLivingBookmark('m1', 'w1', 's1', place, T0, s);
    expect(loadLivingBookmark('m1', 'w1', 's1', T0 + BOOKMARK_TTL_MS - 1, s)).not.toBeNull();
    expect(loadLivingBookmark('m1', 'w1', 's1', T0 + BOOKMARK_TTL_MS + 1, s)).toBeNull();
    expect(s.length).toBe(0);
  });

  it('holds at most fifty chapters per account, dropping the oldest', () => {
    const s = memoryStorage();
    for (let i = 0; i < BOOKMARK_MAX_PER_ACCOUNT + 5; i++) saveLivingBookmark('m1', 'w1', `s${i}`, place, T0 + i, s);
    expect(s.length).toBe(BOOKMARK_MAX_PER_ACCOUNT);
    expect(loadLivingBookmark('m1', 'w1', 's0', T0 + 100, s)).toBeNull();
    expect(loadLivingBookmark('m1', 'w1', 's4', T0 + 100, s)).toBeNull();
    expect(loadLivingBookmark('m1', 'w1', 's5', T0 + 100, s)).not.toBeNull();
  });

  it('⛔ sign-out clears every bookmark and nothing else', () => {
    const s = memoryStorage({ beta_user: '{"id":"m1"}', 'press:returning:draft:x': '{}' });
    saveLivingBookmark('m1', 'w1', 's1', place, T0, s);
    saveLivingBookmark('m1', 'w1', 's2', place, T0, s);
    clearLivingBookmarks(s);
    expect(Object.keys(s.dump()).filter((k) => k.startsWith(BOOKMARK_PREFIX))).toEqual([]);
    expect(s.getItem('beta_user')).toBe('{"id":"m1"}');
  });

  it('ignores a damaged entry and survives a storage that throws', () => {
    const s = memoryStorage({ [bookmarkKey('m1', 'w1', 's1')]: '{not json' });
    expect(loadLivingBookmark('m1', 'w1', 's1', T0, s)).toBeNull();
    const broken: BookmarkStorage = {
      length: 0, key: () => null,
      getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); }, removeItem: () => { throw new Error('denied'); },
    };
    expect(saveLivingBookmark('m1', 'w1', 's1', place, T0, broken)).toBe(false);
    expect(loadLivingBookmark('m1', 'w1', 's1', T0, broken)).toBeNull();
    expect(() => clearLivingBookmarks(broken)).not.toThrow();
  });
});

describe('what comes back on return', () => {
  const kept = { ...place, savedAt: T0 };

  it('the chapter unchanged: scroll and cursor both come back', () => {
    expect(bookmarkRestorePlan(kept, { bodyLength: 3000, editorTextLength: 3000, maxScrollTop: 2000 }))
      .toEqual({ scrollTop: 840, caret: { start: 120, end: 120 } });
  });

  it('⛔ the chapter changed length: the scroll comes back, the cursor does not', () => {
    expect(bookmarkRestorePlan(kept, { bodyLength: 3012, editorTextLength: 3012, maxScrollTop: 2000 }))
      .toEqual({ scrollTop: 840, caret: null });
  });

  it('the scroll is held inside the page as it is now', () => {
    expect(bookmarkRestorePlan(kept, { bodyLength: 3000, editorTextLength: 3000, maxScrollTop: 300 }).scrollTop).toBe(300);
    expect(bookmarkRestorePlan(kept, { bodyLength: 3000, editorTextLength: 3000, maxScrollTop: -5 }).scrollTop).toBe(0);
  });

  it('the cursor is held inside the editor\'s text, and a backward selection is put in order', () => {
    const back = { ...kept, caretStart: 3500, caretEnd: 100 };
    expect(bookmarkRestorePlan(back, { bodyLength: 3000, editorTextLength: 2990, maxScrollTop: 2000 }).caret)
      .toEqual({ start: 100, end: 2990 });
  });
});

describe('where the Living Bookmark is wired (source pins)', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const read = (p: string) => require('fs').readFileSync(require('path').join(process.cwd(), p), 'utf8') as string;

  it.each([
    'lib/http/apiBase.ts', 'lib/auth/authContext.tsx', 'lib/auth/betaSession.ts',
  ])('⛔ sign-out clears the bookmarks: %s', (p) => {
    expect(read(p)).toMatch(/clearLivingBookmarks\(\);/);
  });

  it('⛔ explicit navigation wins: the return restores only when no hand-off named where the writer should be', () => {
    const src = read('app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx');
    const at = src.indexOf('setLivingBookmarkReturn({');
    expect(at).toBeGreaterThan(0);
    const before = src.slice(src.lastIndexOf('readPlaceReturnClient', at), at);
    for (const named of ['planHandoffPlace.current', 'incomingReading', 'incomingObservation', 'incomingAction', 'hasDevelopReturn',
      'reviewReturnRun', 'attentionReturnItemId', 'lineageReturnChapterId', 'requestedEditorialThread']) {
      expect(before).toContain(named);
    }
    /* a chapter named in the link takes the other branch, which never asks for a restore */
    const named = src.slice(src.indexOf('if (requestedSection) {'), src.indexOf('placeReturnHydrated.current = key;\n    let cancelled'));
    expect(named).not.toContain('setLivingBookmarkReturn');
  });

  it('⛔ the view keeps nothing before the writer acts, restores nothing after, and never focuses the editor to restore', () => {
    const src = read('app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx');
    const keep = src.slice(src.indexOf('const keepBookmark = '), src.indexOf('const keepBookmarkNow'));
    expect(keep).toContain('!writerActed.current');
    const restore = src.slice(src.indexOf('const ask = props.livingBookmarkReturn;'), src.indexOf('props.livingBookmarkReturn?.nonce'));
    expect(restore).toContain('writerActed.current');
    expect(restore).not.toMatch(/\.focus\(/);
  });
});
