import { randomUUID } from 'crypto';

/**
 * GUEST-ISO-01 · the only way a chat route names a guest.
 *
 * A guest is anyone without a verified member session. The request's `sessionId` is
 * caller-supplied (ensureSession upserts whatever the body names), so it is not an
 * identity: keying a guest on it lets anyone who knows or picks that id read and
 * continue the conversation, and a sessionId equal to a member id reaches member-keyed
 * reads. This key is minted on the server, fresh for every request, and never derived
 * from anything the caller sent. It cannot be joined, so a guest carries no server-side
 * continuity between requests. The `guest:` prefix cannot collide with a member id.
 */
export const GUEST_KEY_PREFIX = 'guest:';

export function mintGuestKey(): string {
  return `${GUEST_KEY_PREFIX}${randomUUID()}`;
}

export function isGuestKey(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith(GUEST_KEY_PREFIX);
}
