/**
 * TEAM-INVITE-MAIL-01 — recipient-side SMTP rejections for Co-Lab invitations.
 *
 * An invitation goes to an address a member typed. When that address's own server says "domain not
 * found" or "user unknown", the problem is that one recipient — not the sender identity, and not
 * the whole mail transport. The generic classifier reads "domain" + "not found" as OUR sender
 * configuration (provider_config, transport-wide, pages a human); for this purpose that is wrong.
 *
 * Applied to `invite:team` ONLY. Sign-in and practitioner mail keep the generic classification.
 *
 * Conservative by construction: a message that implicates the sender, authentication, relaying,
 * quota or throttling is never treated as recipient-side.
 */

const SENDER_OR_TRANSPORT_SIDE =
  /\b(sender|from address|from field|authenticat\w*|relay\w*|not authorized|unauthorized|spam|blocked|blacklist\w*|quota|rate|throttl\w*|too many|credentials|login|access denied|denied|restricted|suspended|disabled|limit\w*|exceeded|policy)\b/;

const RECIPIENT_SIDE =
  /(recipient address rejected|recipient (unknown|not found)|unknown recipient|user unknown|unknown user|no such user|mailbox (unavailable|not found|unknown|does not exist)|invalid mailbox|domain not found|host not found|address does not exist|user does not exist|undeliverable)/;

export function isRecipientSideSmtpRejection(rawError: unknown): boolean {
  const e = (rawError ?? {}) as { code?: unknown; message?: unknown; response?: unknown };
  if (e.code === 'EAUTH') return false;
  const text = `${typeof e.message === 'string' ? e.message : ''} ${typeof e.response === 'string' ? e.response : ''}`
    .toLowerCase();
  if (!text.trim()) return false;
  if (SENDER_OR_TRANSPORT_SIDE.test(text)) return false;
  return RECIPIENT_SIDE.test(text);
}
