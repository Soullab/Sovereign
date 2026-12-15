/**
 * MEMORY CONSENT: one server-side check that every memory use and save passes.
 *
 * Founder ruling 2026-12-14 ("Yes, enforce it"): a member's memory switch is enforced
 * by the architecture for every memory use and save, not only described in MAIA's
 * instructions. Acceptance principle: consent governs the USE of remembered
 * information, not merely its collection; a withdrawal is respected across every
 * later conversation.
 *
 * The member's switch is `members.conversational_recall_enabled` (Settings →
 * "Conversational recall"). Its disclosure says that turning it off means MAIA will
 * not include prior exchanges in prompts. This module makes that true:
 *
 *   - recall  — may anything from the member's PAST (earlier sessions, relationship
 *               memory, themes, breakthroughs, developmental memories, semantic or
 *               vector hits, derived summaries) be loaded for a prompt?
 *   - collect — may anything new be formed or kept as durable memory (writeback,
 *               relationship essence, themes, breakthroughs, patterns, developmental
 *               memories, theme signals, lattice)? Withdrawal stops collection, so
 *               collect follows recall.
 *
 * Not governed here (each has its own member consent, unchanged): member-placed
 * memory atoms (per-atom return_preference/status) and member-marked episodic
 * moments (episodic_recall_enabled). The conversation transcript itself
 * (conversation_turns) is the member's account history and is still written; only
 * its use as prior material in a later prompt is refused (see the PR record).
 *
 * FAIL CLOSED. A missing member row, an anonymous or malformed id, or a database
 * error all resolve to "no recall, no collection". An unresolved preference must
 * never be treated as though the member consented.
 *
 * A short cache (CONSENT_CACHE_MS) keeps this to one lookup per turn across the many
 * loaders that call it. The consent endpoint clears the entry when the member
 * changes the switch, so a withdrawal takes effect on the next turn.
 */
import { query } from '../db/postgres';
import { memberRef } from '../privacy/memberRef';

export interface MemoryConsent {
  /** May prior (cross-session or derived) material be loaded into a prompt? */
  recall: boolean;
  /** May new durable memory be formed or kept? */
  collect: boolean;
  /** The member's account default is Sanctuary (member_settings.default_memory_mode). */
  sanctuaryDefault: boolean;
  /** Where the answer came from. Anything but 'member' is a refusal by default. */
  source: 'member' | 'anonymous' | 'no_member_row' | 'lookup_failed';
}

// A member-shaped id whose consent cannot be read is held in Sanctuary for an
// undeclared turn: refusing recall but running the turn as Ordinary would let every
// Sanctuary-keyed path proceed for a member whose default may be Sanctuary.
// Anonymous callers have no account default, so they stay Ordinary.
const REFUSED = (source: MemoryConsent['source']): MemoryConsent => ({
  recall: false,
  collect: false,
  sanctuaryDefault: source === 'lookup_failed' || source === 'no_member_row',
  source,
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CONSENT_CACHE_MS = 1500;
const cache = new Map<string, { at: number; value: Promise<MemoryConsent> }>();

async function lookup(memberId: string): Promise<MemoryConsent> {
  try {
    const result = await query<{ recall: boolean | null; default_mode: string | null }>(
      `SELECT m.conversational_recall_enabled AS recall,
              s.default_memory_mode AS default_mode
         FROM members m
         LEFT JOIN member_settings s ON s.member_id = m.id
        WHERE m.id = $1
        LIMIT 1`,
      [memberId],
    );
    const row = result.rows?.[0];
    if (!row) return REFUSED('no_member_row');
    // Column is NOT NULL DEFAULT TRUE; only an explicit TRUE grants recall here.
    const recall = row.recall === true;
    return {
      recall,
      collect: recall,
      sanctuaryDefault: row.default_mode === 'sanctuary',
      source: 'member',
    };
  } catch (err) {
    console.warn(`[MemoryConsent] lookup failed for ${memberRef(memberId)}; refusing recall and collection`, (err as any)?.code ?? 'error');
    return REFUSED('lookup_failed');
  }
}

/** Resolve the member's memory consent. Never throws; refuses on any doubt. */
export async function loadMemoryConsent(memberId: string | null | undefined): Promise<MemoryConsent> {
  if (!memberId || typeof memberId !== 'string' || memberId.startsWith('anon:') || !UUID_RE.test(memberId)) {
    return REFUSED('anonymous');
  }
  const now = Date.now();
  const hit = cache.get(memberId);
  if (hit && now - hit.at < CONSENT_CACHE_MS) return hit.value;
  const value = lookup(memberId);
  cache.set(memberId, { at: now, value });
  // Keep the map small: drop stale entries opportunistically.
  if (cache.size > 500) {
    for (const [k, v] of cache) if (now - v.at >= CONSENT_CACHE_MS) cache.delete(k);
  }
  return value;
}

/** May prior material about this member be loaded into a prompt? */
export async function isRecallPermitted(memberId: string | null | undefined): Promise<boolean> {
  return (await loadMemoryConsent(memberId)).recall;
}

/** May new durable memory be formed or kept for this member? */
export async function isCollectionPermitted(memberId: string | null | undefined): Promise<boolean> {
  return (await loadMemoryConsent(memberId)).collect;
}

/** Forget the cached answer (the consent endpoint calls this when the member changes it). */
export function invalidateMemoryConsent(memberId?: string): void {
  if (memberId) cache.delete(memberId);
  else cache.clear();
}

/**
 * Server-side Sanctuary resolution for a turn, given the device's signal.
 *
 * - An explicit device `true` is Sanctuary.
 * - An explicit device `false` is honoured as the member's per-session choice. Whether the
 *   server should override it with an account default of Sanctuary is SANCTUARY-INIT-GATE-01,
 *   which needs a founder ruling and is NOT decided here.
 * - No device signal (undefined/null) is an undeclared posture. It is never treated as
 *   Ordinary when the member's standing choice is Sanctuary: the account default applies.
 */
export function resolveTurnSanctuary(deviceSignal: unknown, consent: MemoryConsent): boolean {
  if (deviceSignal === true) return true;
  if (deviceSignal === false) return false;
  return consent.sanctuaryDefault;
}
