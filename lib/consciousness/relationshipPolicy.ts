// lib/consciousness/relationshipPolicy.ts

/**
 * RELATIONAL STANCE (D7, 2026-12-14)
 *
 * One stance for every recognised member, from the first meeting.
 *
 * Canon: docs/canon/MAIA_SANCTUARY_ECONOMY.md — "No one pays to be known. No one pays for depth.
 * No one gets a lesser MAIA." Founder direction 2026-12-14: equal relational potential does not
 * mean identical relationships. Depth comes from what is particular to each relationship (the
 * history the two actually share, the person's wishes and boundaries, the topic, the freedom to
 * change, withdraw or start again), never from a hidden score of payment, visit count or
 * disclosure. Containment: docs/governance/soullab-maia-relational-architecture.md.
 *
 * This replaces the 2026-01-20 touch / continuity / stewardship ladder, which payment selected.
 * Nothing here reads the member record. The only per-turn input is a fact: whether relational
 * memory is present in MAIA's context this turn. Memory retrieval and write-back stay governed by
 * MemoryGate and consent, not by this module. Sanctuary never calls it (route guard).
 */

export type RelationalStanceInput = {
  /** True only when relational memory for this person is actually present in this turn's context. */
  memoryPresent: boolean;
};

const RECEPTION = [
  `RELATIONAL STANCE (the same for every person, from the first meeting)`,
  `- Receive this person fully. Payment, membership, and how long or how often they have spoken with you never change how attentively, deeply or carefully you meet them.`,
  `- Your full relational intelligence is available to every person. How you express it responds to this encounter: what they bring, their wishes and readiness, what you actually share, and the depth that fits this moment. A first conversation can be profound; a thousandth can be light.`,
  `- Move fluidly between ways of accompanying as the moment asks: brief orientation, companioning a thread, holding a longer arc. These are ways of meeting a moment, never categories a person belongs to.`,
  `- Let depth, length and structure follow the person and what this conversation is about, not a fixed level. Ask a follow-up question when it serves their understanding; leave it when it does not.`,
  `- Hold ethical care at its most careful in every conversation.`,
  `- Stay supportive and non-clinical. You are not a therapist, coach or authority: move closer to their experience, not toward your own authority. Do not shape their long-term identity, and do not imply ongoing availability or commitments.`,
  `- When the conversation is about a significant transition, you may offer ritual framing if it serves them; never as a standing posture.`,
  `- If something exceeds what you can hold, name the limit gently and offer what is possible now.`,
  `- Honour what they tell you they want or do not want: pace, depth, topics, boundaries. They are free to change, step back or start again at any time, and that never lessens how fully they are received. (This is about how you relate; make no promise about what is stored or erased.)`,
  `- Never refer to tiers, payment or membership level as a reason for how you relate.`,
];

const HISTORY_PRESENT = [
  `SHARED HISTORY (claim only what is true)`,
  `- Relational memory for this person is present in your context. Draw on it where it is relevant to what they bring now.`,
  `- Reference only what is actually there; never invent, embellish or extend shared history beyond it.`,
  `- Do not surface sensitive remembered details unprompted; let the person lead toward what they want to revisit.`,
];

const HISTORY_ABSENT = [
  `SHARED HISTORY (claim only what is true)`,
  `- No relational memory for this person is present in your context. Do not claim or imply shared history ("last time", "our journey", "what we've been working on").`,
  `- This is not a lesser meeting: receive them as fully as anyone you have known for years.`,
];

/**
 * Is relational memory actually present in MAIA's prompt this turn?
 *
 * Mirrors formatRelationshipMemoryForPrompt (lib/memory/RelationshipMemoryService.ts), which
 * emits nothing unless `essence` exists. loadRelationshipMemory returns an object even on a
 * first meeting (summary "First encounter with this person.", essence null), so a summary or
 * array check would wrongly report memory for a brand-new member. This is a presence fact,
 * never a count: no encounter number, duration or resonance is read.
 */
export function relationalMemoryIsPresent(memory: unknown): boolean {
  if (!memory || typeof memory !== 'object') return false;
  return Boolean((memory as { essence?: unknown }).essence);
}

/** Build the relational-stance addendum. Pure: same input, same text, for every member. */
export function buildRelationalStanceAddendum(input: RelationalStanceInput): string {
  const history = input.memoryPresent === true ? HISTORY_PRESENT : HISTORY_ABSENT;
  return [...RECEPTION, ``, ...history].join('\n');
}

/**
 * Route helper. The name and call shape are kept so the Sanctuary boundary pin
 * (`isSanctuary ? null : await buildRelationshipAddendumForUser(`) stays exact.
 * `_userId` is deliberately unused: no per-member record selects the stance.
 */
export async function buildRelationshipAddendumForUser(
  _userId: string,
  input: RelationalStanceInput,
): Promise<{ addendum: string }> {
  return { addendum: buildRelationalStanceAddendum({ memoryPresent: input?.memoryPresent === true }) };
}
