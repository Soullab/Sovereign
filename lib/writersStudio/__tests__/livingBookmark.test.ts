import {
  saveLivingBookmark, loadLivingBookmark, bookmarkRestorePlan, bookmarkKey,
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
const place = { caretStart: 120, caretEnd: 120, scrollTop: 840, bodyLength: 3000, draftRevision: 17 };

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
    expect(Object.keys(JSON.parse(stored[0])).sort()).toEqual(['bodyLength', 'caretEnd', 'caretStart', 'draftRevision', 'savedAt', 'scrollTop']);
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

  /* sign-out holds for the rest of the document, so these run on their own copy of the module */
  const fresh = () => {
    let m!: typeof import('../livingBookmark');
    jest.isolateModules(() => { m = require('../livingBookmark'); });
    return m;
  };

  it('⛔ sign-out clears every bookmark and nothing else', () => {
    const m = fresh();
    const s = memoryStorage({ beta_user: '{"id":"m1"}', 'press:returning:draft:x': '{}' });
    m.saveLivingBookmark('m1', 'w1', 's1', place, T0, s);
    m.saveLivingBookmark('m1', 'w1', 's2', place, T0, s);
    m.clearLivingBookmarks(s);
    expect(Object.keys(s.dump()).filter((k) => k.startsWith(BOOKMARK_PREFIX))).toEqual([]);
    expect(s.getItem('beta_user')).toBe('{"id":"m1"}');
    expect(s.getItem('press:returning:draft:x')).toBe('{}');
  });

  it('⛔ after sign-out, the page leaving cannot write a bookmark back (review 2026-12-06)', () => {
    const m = fresh();
    const s = memoryStorage();
    m.clearLivingBookmarks(s);
    /* pagehide and unmount run after the sign-out step, while an account id may still be readable */
    expect(m.saveLivingBookmark('m1', 'w1', 's1', place, T0 + 1, s)).toBe(false);
    expect(s.length).toBe(0);
  });

  it('⛔ a sign-out in a page that saw no account keeps saving off until the next page load (review at 463d5cf9a)', () => {
    const m = fresh();
    const s = memoryStorage();
    m.clearLivingBookmarks(s);
    s.setItem('beta_user', '{"id":"m2"}');   // signing in always loads a fresh page, so this is only ever a late write
    expect(m.saveLivingBookmark('m2', 'w1', 's1', place, T0, s)).toBe(false);
  });

  it('⛔ saves keyed by a plain member id stay paused even when the sign-in record carries another id, or none (review at 463d5cf9a)', () => {
    const m = fresh();
    const s = memoryStorage({ memberId: 'mX', beta_user: '{"id":"mY"}' });
    m.clearLivingBookmarks(s);   // nothing saved in this page yet
    s.setItem('beta_user', '{"id":"mY","v":2}');   // a late heal
    expect(m.saveLivingBookmark('mX', 'w1', 's1', place, T0, s)).toBe(false);
    expect(m.saveLivingBookmark('mY', 'w1', 's1', place, T0, s)).toBe(false);
    const m2 = fresh();
    const s2 = memoryStorage({ explorerId: 'mZ' });
    m2.onSignInRecordRemovedElsewhere({ key: null, oldValue: null, newValue: null }, s2);   // storage cleared in another tab
    s2.setItem('beta_user', '{"id":"mZ"}');
    expect(m2.saveLivingBookmark('mZ', 'w1', 's1', place, T0, s2)).toBe(false);
    expect(Object.keys(s2.dump()).filter((k) => k.startsWith(BOOKMARK_PREFIX))).toEqual([]);
  });

  it('⛔ a late write of the SAME sign-in record the account left with does not resume saving (founder 2026-12-06: stale asynchronous session writes)', () => {
    const m = fresh();
    const s = memoryStorage({ beta_user: '{"id":"m1","v":1}' });
    expect(m.saveLivingBookmark('m1', 'w1', 's1', place, T0, s)).toBe(true);
    s.removeItem('beta_user');
    m.clearLivingBookmarks(s);
    s.setItem('beta_user', '{"id":"m1","v":1}');   // a session refresh still in flight at sign-out puts the old record back
    expect(m.saveLivingBookmark('m1', 'w1', 's1', place, T0 + 1, s)).toBe(false);
    expect(Object.keys(s.dump()).filter((k) => k.startsWith(BOOKMARK_PREFIX))).toEqual([]);
    s.setItem('beta_user', '{"id":"m1","v":2}');   // the record was rewritten in between (a profile save): still the account that left
    expect(m.saveLivingBookmark('m1', 'w1', 's1', place, T0 + 2, s)).toBe(false);
    expect(Object.keys(s.dump()).filter((k) => k.startsWith(BOOKMARK_PREFIX))).toEqual([]);
    s.setItem('beta_user', '{"id":"m2"}');   // a different account (a repaired session with a new id) resumes
    expect(m.saveLivingBookmark('m2', 'w1', 's1', place, T0 + 3, s)).toBe(true);
  });

  it('⛔ the account that left stays paused even if nothing was saved in this page before sign-out (review at 10be39718)', () => {
    const m = fresh();
    const s = memoryStorage();
    m.onSignInRecordRemovedElsewhere({ key: 'beta_user', oldValue: '{"id":"m1","v":1}', newValue: null }, s);
    s.setItem('beta_user', '{"id":"m1","v":9}');   // a late heal elsewhere writes a newer record for the same account
    expect(m.saveLivingBookmark('m1', 'w1', 's1', place, T0, s)).toBe(false);
  });

  it('⛔ another tab signing out pauses and clears this tab (founder 2026-12-06: cross-tab protection)', () => {
    const m = fresh();
    const s = memoryStorage({ beta_user: '{"id":"m1"}', 'press:returning:draft:x': '{}' });
    expect(m.saveLivingBookmark('m1', 'w1', 's1', place, T0, s)).toBe(true);
    m.onSignInRecordRemovedElsewhere({ key: 'beta_user', oldValue: '{"id":"m1"}', newValue: null }, s);
    expect(Object.keys(s.dump()).filter((k) => k.startsWith(BOOKMARK_PREFIX))).toEqual([]);
    expect(s.getItem('press:returning:draft:x')).toBe('{}');
    expect(m.saveLivingBookmark('m1', 'w1', 's1', place, T0 + 1, s)).toBe(false);   // the same record still readable: stays paused
  });

  it('another tab clearing all storage pauses this tab; unrelated changes and new sign-ins do not', () => {
    const m = fresh();
    const s = memoryStorage({ beta_user: '{"id":"m1"}' });
    m.onSignInRecordRemovedElsewhere({ key: 'theme', oldValue: 'a', newValue: 'b' }, s);
    m.onSignInRecordRemovedElsewhere({ key: 'beta_user', oldValue: '{"id":"m0"}', newValue: '{"id":"m1"}' }, s);
    expect(m.saveLivingBookmark('m1', 'w1', 's1', place, T0, s)).toBe(true);
    m.onSignInRecordRemovedElsewhere({ key: null, oldValue: null, newValue: null }, s);   // localStorage.clear() in another tab
    s.removeItem('beta_user');
    expect(m.saveLivingBookmark('m1', 'w1', 's1', place, T0 + 1, s)).toBe(false);
    s.setItem('beta_user', '{"id":"m2"}');
    expect(m.saveLivingBookmark('m2', 'w1', 's1', place, T0 + 2, s)).toBe(true);
  });

  it('⛔ another tab signs out while the sign-in record is already absent: bookmarks still clear and this tab cannot recreate them (founder 2026-12-06)', () => {
    /* Removing an absent key changes nothing, so the browser sends no beta_user event. This tab only hears what the other
       tab's sign-out actually changed in shared storage: the plain member id going, and its clear removing bookmark keys. */
    const m = fresh();
    const s = memoryStorage({ memberId: 'mX', explorerId: 'mX' });   // signed in by plain id; no sign-in record in this storage
    expect(m.saveLivingBookmark('mX', 'w1', 's1', place, T0, s)).toBe(true);
    const keys = Object.keys(s.dump()).filter((k) => k.startsWith(BOOKMARK_PREFIX));
    expect(keys).toHaveLength(1);
    /* the other tab: removeItem('beta_user') (absent: no event), removeItem('memberId'), then its own clearLivingBookmarks() */
    s.removeItem('memberId');
    m.onSignInRecordRemovedElsewhere({ key: 'memberId', oldValue: 'mX', newValue: null }, s);
    for (const k of keys) {
      const old = s.getItem(k);
      s.removeItem(k);
      m.onSignInRecordRemovedElsewhere({ key: k, oldValue: old, newValue: null }, s);
    }
    expect(Object.keys(s.dump()).filter((k) => k.startsWith(BOOKMARK_PREFIX))).toEqual([]);
    /* this tab's leave handlers, keyed by whatever id is still readable (explorerId lingers), must not write one back */
    expect(m.saveLivingBookmark('mX', 'w1', 's1', place, T0 + 1, s)).toBe(false);
    expect(Object.keys(s.dump()).filter((k) => k.startsWith(BOOKMARK_PREFIX))).toEqual([]);
  });

  it('another tab pruning an old bookmark, or writing ids, is normal use and does not pause this tab', () => {
    const m = fresh();
    const s = memoryStorage({ beta_user: '{"id":"m1"}', memberId: 'm1' });
    m.onSignInRecordRemovedElsewhere({ key: bookmarkKey('m1', 'w9', 's9'), oldValue: '{}', newValue: null }, s);
    m.onSignInRecordRemovedElsewhere({ key: 'memberId', oldValue: null, newValue: 'm1' }, s);
    m.onSignInRecordRemovedElsewhere({ key: 'explorerName', oldValue: 'Bea', newValue: null }, s);   // removing an unrelated key
    expect(m.saveLivingBookmark('m1', 'w1', 's1', place, T0, s)).toBe(true);
    expect(Object.keys(s.dump()).filter((k) => k.startsWith(BOOKMARK_PREFIX))).toHaveLength(1);
  });

  it('⛔ another tab removing the legacy explorer id pauses this tab for that id too', () => {
    const m = fresh();
    const s = memoryStorage({ explorerId: 'mE' });
    expect(m.saveLivingBookmark('mE', 'w1', 's1', place, T0, s)).toBe(true);
    s.removeItem('explorerId');
    m.onSignInRecordRemovedElsewhere({ key: 'explorerId', oldValue: 'mE', newValue: null }, s);
    expect(Object.keys(s.dump()).filter((k) => k.startsWith(BOOKMARK_PREFIX))).toEqual([]);
    s.setItem('beta_user', '{"id":"mE"}');   // a late write for the same account
    expect(m.saveLivingBookmark('mE', 'w1', 's1', place, T0 + 1, s)).toBe(false);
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
    expect(() => fresh().clearLivingBookmarks(broken)).not.toThrow();
  });
});

describe('what comes back on return', () => {
  const kept = { ...place, savedAt: T0 };

  const now = (over: Partial<{ bodyLength: number; editorTextLength: number; maxScrollTop: number; draftRevision: number | null }> = {}) =>
    ({ bodyLength: 3000, editorTextLength: 3000, maxScrollTop: 2000, draftRevision: 17, ...over });

  it('the draft unchanged: scroll and cursor both come back', () => {
    expect(bookmarkRestorePlan(kept, now())).toEqual({ scrollTop: 840, caret: { start: 120, end: 120 } });
  });

  it('⛔ the chapter changed length: the scroll comes back, the cursor does not', () => {
    expect(bookmarkRestorePlan(kept, now({ bodyLength: 3012, editorTextLength: 3012, draftRevision: 18 })))
      .toEqual({ scrollTop: 840, caret: null });
  });

  it('⛔ an edit of exactly the same length: the scroll comes back, the cursor does not (founder 2026-12-06, cursor fidelity)', () => {
    // "gate was shut" → "gate was open" style edit: same length, different words, so the saved revision moved
    expect(bookmarkRestorePlan(kept, now({ draftRevision: 18 }))).toEqual({ scrollTop: 840, caret: null });
  });

  it('⛔ a revision that is not known, then or now, never restores the cursor', () => {
    expect(bookmarkRestorePlan({ ...kept, draftRevision: null }, now()).caret).toBeNull();
    expect(bookmarkRestorePlan(kept, now({ draftRevision: null })).caret).toBeNull();
  });

  it('an entry kept before the revision was recorded reads back with no revision, so it restores scroll only', () => {
    const s = memoryStorage({ [bookmarkKey('m1', 'w1', 's1')]: JSON.stringify({ caretStart: 5, caretEnd: 5, scrollTop: 40, bodyLength: 10, savedAt: T0 }) });
    const b = loadLivingBookmark('m1', 'w1', 's1', T0, s)!;
    expect(b.draftRevision).toBeNull();
    expect(bookmarkRestorePlan(b, now({ bodyLength: 10, editorTextLength: 10 })).caret).toBeNull();
  });

  it('the scroll is held inside the page as it is now', () => {
    expect(bookmarkRestorePlan(kept, now({ maxScrollTop: 300 })).scrollTop).toBe(300);
    expect(bookmarkRestorePlan(kept, now({ maxScrollTop: -5 })).scrollTop).toBe(0);
  });

  it('the cursor is held inside the editor\'s text, and a backward selection is put in order', () => {
    const back = { ...kept, caretStart: 3500, caretEnd: 100 };
    expect(bookmarkRestorePlan(back, now({ editorTextLength: 2990 })).caret)
      .toEqual({ start: 100, end: 2990 });
  });
});

describe('where the Living Bookmark is wired (source pins)', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const read = (p: string) => require('fs').readFileSync(require('path').join(process.cwd(), p), 'utf8') as string;

  it.each([
    'lib/http/apiBase.ts', 'lib/auth/authContext.tsx', 'lib/auth/betaSession.ts',
    'app/house/AccountMenu.tsx', 'components/studio/AccountPopover.tsx', 'app/signout/page.tsx',
    'app/studio/account/page.tsx', 'components/account/AccountSettings.tsx',
  ])('⛔ sign-out clears the bookmarks, and cannot let them be written again: %s', (p) => {
    /* comments removed, so a comment can never satisfy the rule */
    const src = read(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const calls = [...src.matchAll(/clearLivingBookmarks\(\);/g)].map((m) => m.index as number);
    expect(calls.length).toBeGreaterThan(0);
    /* one account-lifecycle rule for every site (founder 2026-12-06): the sign-in record goes BEFORE the clear, in the same
       function and close by, so the pause the clear sets holds until the next sign-in and nothing on the page leaving can write a
       bookmark back. Checked for EVERY call, against its own removal (review 2026-12-06: an earlier, unrelated removal elsewhere
       in the file must not satisfy it). */
    const viaList = /LOCAL_KEYS = \[[^\]]*'beta_user'/.test(src);
    for (const clear of calls) {
      const removal = Math.max(src.lastIndexOf("removeItem('beta_user')", clear),
        viaList ? src.lastIndexOf('of LOCAL_KEYS) localStorage.removeItem', clear) : -1);
      expect(removal).toBeGreaterThan(-1);
      const between = src.slice(removal, clear);
      expect(between.length).toBeLessThan(700);
      expect(between).not.toMatch(/\bfunction\b|=>\s*\{|\n(export )?(async )?function|\n\s{0,2}\}\n/);
    }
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
    /* a chapter named in the link restores only when the page was the browser's own reload, and never over a hand-off */
    const named = src.slice(src.indexOf('if (requestedSection) {'), src.indexOf('placeReturnHydrated.current = key;\n    reloadedAtArrival.current = false;\n    let cancelled'));
    const asks = named.split('setLivingBookmarkReturn(').length - 1;
    expect(asks).toBe(1);
    const guard = named.slice(0, named.indexOf('setLivingBookmarkReturn('));
    expect(guard).toContain('reloadedAtArrival.current');
    for (const handOff of ['planHandoffPlace.current', 'incomingReading', 'incomingObservation', 'incomingAction', 'hasDevelopReturn',
      'reviewReturnRun', 'attentionReturnItemId', 'lineageReturnChapterId', 'requestedEditorialThread']) {
      expect(guard).toContain(handOff);
    }
  });

  it('⛔ the reload answer is given once per document, so an in-app link after a reload is never treated as one', () => {
    const src = read('app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx');
    const fn = src.slice(src.indexOf('function pageWasReloaded'), src.indexOf('export default function FlagshipWriteEditController'));
    expect(fn).toMatch(/if \(reloadAnswered\) return false;\s*reloadAnswered = true;/);
    expect(fn).toContain("nav?.type !== 'reload'");
    /* only a reload of the Studio's own address: its code can first load after an in-app link from another reloaded page */
    expect(fn).toMatch(/strip\(nav\.name\) === strip\(window\.location\.href\)/);
    /* and the answer is used by one arrival only */
    const src2 = src.slice(src.indexOf('if (requestedSection) {'));
    expect(src2.split('reloadedAtArrival.current = false').length - 1).toBe(2);
  });

  it('⛔ a hand-off that lands after the return was asked for still wins: each one withdraws it', () => {
    const src = read('app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx');
    const sets = src.match(/planHandoffPlace\.current = [^;]+;\n\s*setLivingBookmarkReturn\(null\)/g) ?? [];
    expect(sets).toHaveLength(3);
    expect((src.match(/planHandoffPlace\.current = (?!null)/g) ?? []).length).toBe(3);
  });

  it('⛔ the view keeps nothing before the writer acts, restores nothing after, and never focuses the editor to restore', () => {
    const src = read('app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx');
    const keep = src.slice(src.indexOf('const keepBookmark = '), src.indexOf('const keepBookmarkNow'));
    expect(keep).toContain('!writerActed.current');
    /* walk 2026-12-06: inserted text with no key or pointer (dictation, IME) left the bookmark behind the edit */
    expect(src).toMatch(/const gestures = \[[^\]]*'beforeinput'/);
    const restore = src.slice(src.indexOf('const ask = props.livingBookmarkReturn;'), src.indexOf('props.livingBookmarkReturn?.nonce'));
    expect(restore).toContain('writerActed.current');
    expect(restore).not.toMatch(/\.focus\(/);
  });
});
