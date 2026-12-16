/**
 * THE STANDING READ CAPABILITY - the authorization sequence made structural.
 *
 *   POSSESSION OF PLAINTEXT IS NOT DISCLOSURE. An integrity read may hold the
 *   writer's characters; only a cognition-bound read needs authority.
 *
 * WHAT THIS CLOSES. Reading saved chapters under a standing grant is a four-step
 * sequence, and until now two routes each performed it from memory:
 *
 *   read the grant -> mint one receipt per section -> RE-READ the grant and
 *   compare -> only then load the text
 *
 * Every step is load-bearing. The re-read is what makes a revocation effective
 * mid-act: it closes the window between the first grant read and the load. Both
 * routes get it right today. The guarantee is that they remembered - and that
 * vocabulary has already grown from one gesture to several, with more surfaces
 * reading the Work each month.
 *
 * So the sequence lives here, once, and the loader is unreachable without its
 * result: `readSuppliedSectionsUnder` takes a capability no other module can
 * construct. A caller that skips a step does not fail a check - it has nothing
 * to pass.
 *
 * NOT GATED, DELIBERATELY: `loadSuppliedSections` itself. The plans route reads
 * chapter bodies to compute staleness digests, under a grant but with no
 * receipt, and that is correct: the characters terminate in a digest and never
 * reach cognition. Gating it would make this capability a general permission
 * system for every function that touches a chapter, which is not what the
 * disclosure boundary is for.
 */

import { randomUUID } from 'crypto';
import { establishDisclosureBoundary, mayCrossBoundary } from './disclosureBoundary';
import { loadActiveGrant, loadSuppliedSections, type SuppliedSection } from './workReadScopeRead';
import type { ActiveGrant } from '@/lib/manuscript/ask/workReadScope';
import type { TurnPosture } from '@/lib/sanctuary/turnPosture';

/**
 * Proof that the whole sequence ran, for exactly these sections, under exactly
 * this grant. Unforgeable by construction: a private field no other module can
 * produce, plus module-private provenance. The repository's own idiom.
 */
export class StandingReadCapability {
  /** @internal Never read. Its existence is what makes the class unconstructable elsewhere. */
  private readonly __standingRead!: never;
  /** @internal */ readonly memberId!: string;
  /** @internal */ readonly manuscriptId!: string;
  /** @internal The scope event this read stands on; it was re-read and matched. */
  readonly grantId!: string;
  /** @internal The sections a receipt was minted for, and the only ones loadable. */
  readonly ids!: readonly string[];
  /** The ids of the minted receipts, in the order their sections were authorized. */
  readonly disclosureIds!: readonly string[];
}

const MINTED = new WeakSet<object>();

/** True iff this object was produced here. */
export function isMintedStandingRead(c: unknown): c is StandingReadCapability {
  return typeof c === 'object' && c !== null && MINTED.has(c);
}

export type StandingReadRefusal =
  /** No section was selected; there was nothing to authorize. */
  | 'nothing_selected'
  /** A receipt could not be minted. Nothing beyond this point was read. */
  | 'receipt_unavailable'
  /** The grant changed between the first read and the load. Nothing was read. */
  | 'permission_changed';

export type StandingReadOutcome =
  | { readonly kind: 'authorized'; readonly capability: StandingReadCapability }
  | { readonly kind: 'refused'; readonly reason: StandingReadRefusal };

/**
 * Run the sequence. The caller decides WHETHER a standing read applies at all -
 * sanctuary, an unknown posture, a missing grant, which sections are in scope -
 * and hands in the grant it read. What belongs here is the ORDER, and the fact
 * that nothing loads unless the order held.
 */
export async function authorizeStandingRead(opts: {
  readonly memberId: string;
  readonly manuscriptId: string;
  /** The Living Work the grant belongs to; the grant is re-read against it. */
  readonly livingWorkId: string;
  readonly grant: ActiveGrant;
  readonly ids: readonly string[];
  readonly requestId: string;
  readonly posture: TurnPosture;
  readonly sessionId: string | null;
}): Promise<StandingReadOutcome> {
  if (opts.ids.length === 0) return { kind: 'refused', reason: 'nothing_selected' };

  const disclosureIds: string[] = [];
  for (const sectionRef of opts.ids) {
    const b = await establishDisclosureBoundary({
      requestId: opts.requestId,
      posture: opts.posture,
      memberId: opts.memberId,
      sessionId: opts.sessionId,
      disclosure: {
        disclosureId: randomUUID(),
        boundary: 'writers_studio.work_conversation->maia_cognition',
        sourceClass: 'work',
        participationBasis: 'standing_authorization',
        sourceRef: opts.manuscriptId,
        scopeKind: 'section',
        sectionRef,
        gesture: 'standing_read_scope',
        scopeEventId: opts.grant.id,
      },
    });
    /* One receipt per section, minted BEFORE any saved text is loaded. A refusal
       stops the whole read: accountability is per crossing, so a partial mint
       would leave text crossing that no receipt describes. */
    if (!mayCrossBoundary(b)) return { kind: 'refused', reason: 'receipt_unavailable' };
    disclosureIds.push(b.disclosureId);
  }

  /* THE RE-READ. Revocation can land between the first read of the grant and
     now, so the grant is read again AFTER minting and BEFORE any text loads. A
     grant that is no longer the same grant authorizes nothing, however recently
     it did. */
  if ((await loadActiveGrant(opts.memberId, opts.livingWorkId))?.id !== opts.grant.id) {
    return { kind: 'refused', reason: 'permission_changed' };
  }

  const capability = Object.create(StandingReadCapability.prototype) as StandingReadCapability;
  for (const [k, v] of Object.entries({
    memberId: opts.memberId, manuscriptId: opts.manuscriptId, grantId: opts.grant.id,
    ids: Object.freeze([...opts.ids]), disclosureIds: Object.freeze([...disclosureIds]),
  })) Object.defineProperty(capability, k, { value: v, enumerable: false });
  MINTED.add(capability);
  return { kind: 'authorized', capability };
}

/**
 * The cognition-bound load. Reads exactly the sections the capability names, for
 * the member and manuscript it names - so a capability cannot be pointed at
 * other material, and there is no argument through which to try.
 */
export async function readSuppliedSectionsUnder(
  capability: StandingReadCapability,
): Promise<readonly SuppliedSection[]> {
  if (!isMintedStandingRead(capability)) {
    throw new Error('[DISCLOSURE] not a minted standing-read capability - refusing to load saved text');
  }
  return loadSuppliedSections(capability.manuscriptId, capability.memberId, capability.ids);
}
