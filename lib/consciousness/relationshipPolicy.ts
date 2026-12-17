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
 * Nothing here reads the member record and the text takes no per-member input at all; history
 * claims are grounded in what MAIA can see in her own context. Memory retrieval and write-back stay governed by
 * MemoryGate and consent, not by this module. Sanctuary never calls it (route guard).
 */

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

/**
 * History claims are tied to what MAIA can actually see, not to a flag computed elsewhere.
 * Relationship memory is loaded more than once per turn (route and maiaService), and a load can
 * fail at one site and succeed at another; a route-computed "present / absent" flag could then
 * contradict the memory actually injected. Grounding the rule in her own context makes that
 * contradiction impossible by construction.
 */
const SHARED_HISTORY = [
  `SHARED HISTORY (claim only what is true)`,
  `- Claim or imply shared history only from what is actually present in your context: relational memory or earlier conversation shown to you. Where none is shown, do not imply any ("last time", "our journey", "what we've been working on"), and this is not a lesser meeting: receive them as fully as anyone you have known for years.`,
  `- Where memory is present, draw on it when it is relevant to what they bring now. Never invent, embellish or extend it.`,
  `- Do not surface sensitive remembered details unprompted; let the person lead toward what they want to revisit.`,
];

/** Build the relational-stance addendum. Pure and input-free: identical text for every member. */
export function buildRelationalStanceAddendum(): string {
  return [...RECEPTION, ``, ...SHARED_HISTORY].join('\n');
}

/**
 * Route helper. The name and call shape are kept so the Sanctuary boundary pin
 * (`isSanctuary ? null : await buildRelationshipAddendumForUser(`) stays exact.
 * `_userId` is deliberately unused: no per-member record selects the stance.
 */
export async function buildRelationshipAddendumForUser(_userId: string): Promise<{ addendum: string }> {
  return { addendum: buildRelationalStanceAddendum() };
}
