/**
 * The Living Bookmark: where the writer was on the page, kept on this device.
 *
 * Founder decision 2026-12-06 ("Yes, build Unit 3", #1800 WS-CONTINUOUS-EDITORIAL-01). A return already brings the
 * writer back to the right chapter (server place store, `app/api/writers-studio/return/place`). It did not bring back
 * the scroll position or the cursor: scroll lived in memory for one visit, and the cursor was never restored in Write.
 * This follows the Working Draft's pattern (`app/press/manuscript/returningState.ts`), with what that pattern lacked.
 *
 * What it keeps, per account, per manuscript, per chapter: two cursor offsets, a scroll offset, the chapter's length,
 * the draft's saved revision number and the time. Nothing else.
 * ⛔ NO TEXT. Not an excerpt, not a digest, not a fingerprint of the writer's words (founder 2026-12-06: "even
 *    fingerprints need privacy and retention review"). The chapter's length is the only fact about the words.
 * ⛔ PER ACCOUNT. The account id is part of the key; with no account, nothing is kept. Another account's entries are
 *    removed the first time this one writes, so a shared device does not keep them.
 * ⛔ BOUNDED. Thirty days, fifty chapters per account, and all of it cleared on sign-out (`clearLivingBookmarks`).
 * ⛔ NEVER LOAD-BEARING. Every storage failure is swallowed; the writer's words are never touched by this file.
 * ⛔ IT DECIDES NOTHING. It does not choose the chapter (the server place and any explicit link do), it opens no
 *    conversation, and it gives MAIA nothing.
 *
 * Pure apart from the storage it is handed.
 */
import { releaseOpeningConversation } from './openingConversationMemory';


export interface LivingBookmark {
  readonly caretStart: number;
  readonly caretEnd: number;
  readonly scrollTop: number;
  /** The chapter's length when this was kept. */
  readonly bodyLength: number;
  /**
   * The draft's saved revision number when this was kept (the server-acknowledged version, whole draft). The cursor comes
   * back only if it is the same now: an edit of the same length changes it, so equal length is never taken as proof that
   * the words are unchanged (founder 2026-12-06, "cursor fidelity"). Null when it was not known.
   */
  readonly draftRevision: number | null;
  readonly savedAt: number;
}

export interface BookmarkStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const BOOKMARK_PREFIX = 'ws:bookmark:v1:';
export const BOOKMARK_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const BOOKMARK_MAX_PER_ACCOUNT = 50;

const SEP = '|';

/** Set by sign-out. The page's own leave handlers run AFTER sign-out clears (pagehide, unmount), and must not write a
    bookmark back (review 2026-12-06). Every sign-out removes the sign-in record (`beta_user`) before it clears, and every
    sign-in or repaired session writes it again, so saving resumes only once an account has signed in since: a sign-out
    followed by a sign-in in the same page, or a repaired session, keeps its bookmarks (re-review 2026-12-06). */
let pausedBySignOut = false;
const SIGN_IN_RECORD = 'beta_user';
/** The account that signed out (founder 2026-12-06: "prevention of stale asynchronous session writes"; security reviews at
    10be39718 and 463d5cf9a). A session step still in flight at sign-out (a heal, a profile save, a refresh) can write that
    account's sign-in record back AFTER the sign-out. So every account id this page has seen (the sign-in record's id and the
    member ids saves are keyed by) stays paused for the rest of the page: no later write of its record, stale or current,
    resumes it. If the page saw no id at all, saving stays off until the next page load. Signing in again always loads a fresh
    page (the sign-in page finishes with a full navigation), which starts this module anew. A different account never seen in
    this page (for example a repaired session replacing a damaged id) resumes once its sign-in record is in place. */
const seenIds = new Set<string>();
const pausedMembers = new Set<string>();
let pausedWithoutId = false;
/** Where the page keeps who is signed in: the sign-in record, and the plain ids saves are keyed by (lib/http/apiBase.ts). */
const PLAIN_ID_KEYS = ['memberId', 'explorerId'] as const;

function readRecord(storage: BookmarkStorage): string | null {
  try {
    return storage.getItem(SIGN_IN_RECORD);
  } catch {
    return null;
  }
}

function memberIdOf(record: string | null): string | null {
  if (!record) return null;
  try {
    const id = (JSON.parse(record) as { id?: unknown })?.id;
    return typeof id === 'string' && id ? id : null;
  } catch {
    return null;
  }
}

function noteIds(storage: BookmarkStorage | null): void {
  if (!storage) return;
  const id = memberIdOf(readRecord(storage));
  if (id) seenIds.add(id);
  for (const k of PLAIN_ID_KEYS) {
    try {
      const v = storage.getItem(k);
      if (v) seenIds.add(v);
    } catch {
      /* unreadable: nothing to note */
    }
  }
}

function pause(previousRecord: string | null): void {
  pausedBySignOut = true;
  const id = memberIdOf(previousRecord);
  if (id) seenIds.add(id);
  for (const seen of seenIds) pausedMembers.add(seen);
  if (pausedMembers.size === 0) pausedWithoutId = true;
}

function signedInSinceSignOut(storage: BookmarkStorage, memberId: string): boolean {
  if (pausedMembers.has(memberId)) return false;
  if (!pausedBySignOut) {
    seenIds.add(memberId);
    noteIds(storage);
    return true;
  }
  if (pausedWithoutId || !readRecord(storage)) return false;
  pausedBySignOut = false;
  return true;
}

/**
 * Another tab signed out (founder 2026-12-06: "cross-tab protection"). The browser tells every other tab when the sign-in
 * record is removed or storage is cleared; this tab then pauses as if it had signed out itself, and clears, so a Studio left
 * open elsewhere cannot keep or restore a bookmark for the account that left.
 *
 * If the sign-in record was already absent, removing it again changes nothing and the browser sends no event for it. The
 * other tab's sign-out still removes the plain member ids (every place that removes them is a sign-out or a forced re-sign-in),
 * so their removal counts too (founder 2026-12-06: the absent-record cross-tab case).
 */
export function onSignInRecordRemovedElsewhere(event: { key: string | null; newValue: string | null; oldValue: string | null }, storage: BookmarkStorage | null = browserStorage()): void {
  const plainId = event.key !== null && (PLAIN_ID_KEYS as readonly string[]).includes(event.key);
  if (event.key !== null && !((event.key === SIGN_IN_RECORD || plainId) && event.newValue === null)) return;
  if (plainId && event.oldValue) seenIds.add(event.oldValue);
  noteIds(storage);
  pause(plainId ? null : event.oldValue);
  clearStored(storage);
}

if (typeof window !== 'undefined') {
  try {
    noteIds(window.localStorage);
    window.addEventListener('storage', (e: StorageEvent) => {
      if (e.storageArea !== window.localStorage) return;
      onSignInRecordRemovedElsewhere(e);
    });
  } catch {
    /* storage unavailable: nothing is kept anyway */
  }
}

function browserStorage(): BookmarkStorage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function usableId(id: string | null | undefined): id is string {
  return typeof id === 'string' && id.length > 0 && id.length <= 200 && !id.includes(SEP);
}

export function bookmarkKey(memberId: string, manuscriptId: string, sectionId: string): string {
  return `${BOOKMARK_PREFIX}${memberId}${SEP}${manuscriptId}${SEP}${sectionId}`;
}

function memberOfKey(key: string): string | null {
  if (!key.startsWith(BOOKMARK_PREFIX)) return null;
  return key.slice(BOOKMARK_PREFIX.length).split(SEP)[0] ?? null;
}

function count(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0;
}

function parse(raw: string | null): LivingBookmark | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<LivingBookmark>;
    if (!count(p.caretStart) || !count(p.caretEnd) || !count(p.scrollTop) || !count(p.bodyLength) || !count(p.savedAt)) {
      return null;
    }
    const draftRevision = count(p.draftRevision) ? p.draftRevision : null;
    return { caretStart: p.caretStart, caretEnd: p.caretEnd, scrollTop: p.scrollTop, bodyLength: p.bodyLength, draftRevision, savedAt: p.savedAt };
  } catch {
    return null;
  }
}

/** Every bookmark key on this device. */
function allKeys(storage: BookmarkStorage): string[] {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && k.startsWith(BOOKMARK_PREFIX)) keys.push(k);
  }
  return keys;
}

/**
 * Keep where the writer is. Only these numbers are written: the object is rebuilt here, so nothing a caller
 * passes beyond them can reach storage.
 */
export function saveLivingBookmark(
  memberId: string | null, manuscriptId: string | null, sectionId: string | null,
  place: { caretStart: number; caretEnd: number; scrollTop: number; bodyLength: number; draftRevision?: number | null },
  now: number = Date.now(), storage: BookmarkStorage | null = browserStorage(),
): boolean {
  if (!storage || !usableId(memberId) || !usableId(manuscriptId) || !usableId(sectionId)) return false;
  if (!signedInSinceSignOut(storage, memberId)) return false;
  if (!count(place.caretStart) || !count(place.caretEnd) || !count(place.scrollTop) || !count(place.bodyLength)) return false;
  const kept: LivingBookmark = {
    caretStart: Math.floor(place.caretStart), caretEnd: Math.floor(place.caretEnd),
    scrollTop: Math.round(place.scrollTop), bodyLength: Math.floor(place.bodyLength),
    draftRevision: count(place.draftRevision) ? Math.floor(place.draftRevision) : null, savedAt: now,
  };
  try {
    storage.setItem(bookmarkKey(memberId, manuscriptId, sectionId), JSON.stringify(kept));
    prune(memberId, now, storage);
    return true;
  } catch {
    return false;
  }
}

/** Another account's entries go; this account's expired entries go; past fifty, the oldest go. */
function prune(memberId: string, now: number, storage: BookmarkStorage): void {
  const mine: Array<{ key: string; savedAt: number }> = [];
  for (const k of allKeys(storage)) {
    if (memberOfKey(k) !== memberId) { storage.removeItem(k); continue; }
    const b = parse(storage.getItem(k));
    if (!b || now - b.savedAt > BOOKMARK_TTL_MS) { storage.removeItem(k); continue; }
    mine.push({ key: k, savedAt: b.savedAt });
  }
  if (mine.length <= BOOKMARK_MAX_PER_ACCOUNT) return;
  mine.sort((a, b) => a.savedAt - b.savedAt);
  for (const old of mine.slice(0, mine.length - BOOKMARK_MAX_PER_ACCOUNT)) storage.removeItem(old.key);
}

/** Where this account was in this chapter, if it was here in the last thirty days. */
export function loadLivingBookmark(
  memberId: string | null, manuscriptId: string | null, sectionId: string | null,
  now: number = Date.now(), storage: BookmarkStorage | null = browserStorage(),
): LivingBookmark | null {
  if (!storage || !usableId(memberId) || !usableId(manuscriptId) || !usableId(sectionId)) return null;
  try {
    const key = bookmarkKey(memberId, manuscriptId, sectionId);
    const b = parse(storage.getItem(key));
    if (!b) return null;
    if (now - b.savedAt > BOOKMARK_TTL_MS) { storage.removeItem(key); return null; }
    return b;
  } catch {
    return null;
  }
}

/**
 * What to restore. The scroll always comes back, held inside the page as it is now. The cursor comes back only when the
 * draft is at the same saved revision it was AND the chapter is the same length: any edit since (on another device, in
 * another chapter, or one of exactly the same length) means a cursor is never guessed into words that may have moved.
 */
export function bookmarkRestorePlan(
  b: LivingBookmark,
  now: { bodyLength: number; editorTextLength: number; maxScrollTop: number; draftRevision: number | null },
): { scrollTop: number; caret: { start: number; end: number } | null } {
  const scrollTop = Math.max(0, Math.min(b.scrollTop, Math.max(0, now.maxScrollTop)));
  const sameRevision = b.draftRevision !== null && now.draftRevision !== null && b.draftRevision === now.draftRevision;
  if (!sameRevision || b.bodyLength !== now.bodyLength) return { scrollTop, caret: null };
  const clamp = (n: number) => Math.max(0, Math.min(n, now.editorTextLength));
  const start = clamp(Math.min(b.caretStart, b.caretEnd));
  const end = clamp(Math.max(b.caretStart, b.caretEnd));
  return { scrollTop, caret: { start, end } };
}

/** Sign-out: every account's bookmarks leave this device. */
export function clearLivingBookmarks(storage: BookmarkStorage | null = browserStorage()): void {
  // The New Work conversation this tab holds in memory goes too: signing out does not always reload the page.
  releaseOpeningConversation();
  noteIds(storage);
  pause(null);
  clearStored(storage);
}

function clearStored(storage: BookmarkStorage | null): void {
  if (!storage) return;
  try {
    for (const k of allKeys(storage)) storage.removeItem(k);
  } catch {
    /* courtesy only */
  }
}

/** The cursor's offsets inside an editor element, counted in its text. Null when the cursor is not in it. */
export function caretOffsetsIn(editor: HTMLElement): { start: number; end: number } | null {
  const selection = typeof window !== 'undefined' ? window.getSelection() : null;
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!editor.contains(range.startContainer) || !editor.contains(range.endContainer)) return null;
  const measure = (node: Node, offset: number) => {
    const r = document.createRange();
    r.selectNodeContents(editor);
    r.setEnd(node, offset);
    return r.toString().length;
  };
  return { start: measure(range.startContainer, range.startOffset), end: measure(range.endContainer, range.endOffset) };
}

/** Put the cursor back at text offsets inside an editor element. Does not move focus. */
export function placeCaretIn(editor: HTMLElement, start: number, end: number): boolean {
  const selection = typeof window !== 'undefined' ? window.getSelection() : null;
  if (!selection) return false;
  const locate = (target: number): { node: Node; offset: number } => {
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let seen = 0;
    let last: Text | null = null;
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      if (seen + n.data.length >= target) return { node: n, offset: target - seen };
      seen += n.data.length;
      last = n;
    }
    return last ? { node: last, offset: last.data.length } : { node: editor, offset: 0 };
  };
  const a = locate(start);
  const b = locate(end);
  const range = document.createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
}
