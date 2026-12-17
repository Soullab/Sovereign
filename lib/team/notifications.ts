// Team Soullab — Email Notice Module
// All sends are fire-and-forget. Never throws. Never blocks message delivery.

import { query } from '@/lib/db/postgres';
import { sendEmail } from '@/lib/email/sendEmail';
import {
  TEAM_NOTICE_SUPPRESSED_CODE,
  teamNoticeConversationKey,
  teamNoticeIdempotencyKey,
  type TeamNoticePurpose,
} from '@/lib/email/senderCapacity';
import { resolveNotificationPreference } from '@/lib/team/notificationPreferences';

/** Ceiling on mention notifications from one message. Exceeding it logs loudly. */
const MAX_MENTION_FANOUT = 25;

/** Failures that mean every remaining send would fail too. */
const TRANSPORT_WIDE_FAILURES = new Set<string>([
  'quota_exceeded', 'provider_auth', 'provider_config', 'not_configured',
]);

/**
 * Team notifications stay non-fatal — a refused notification must never break
 * the message that triggered it. But `catch {}` around a provider that reports
 * refusals by RESOLVING recorded nothing at all, so an outage in this lane was
 * completely invisible. Non-fatal is not the same as unobserved.
 */
async function reportIfRefused(
  purpose: string,
  result: { success: boolean; failureKind?: string; providerCode?: string }
): Promise<void> {
  if (result.success) return;
  // A debounced notice is the design working, not a refusal worth an error line.
  if (result.providerCode === TEAM_NOTICE_SUPPRESSED_CODE) return;
  console.error(
    `[team/notify] ${purpose} REFUSED failureKind=${result.failureKind ?? 'unclassified'} providerCode=${result.providerCode ?? 'unnamed'}`
  );
}

// Team notices go out through the managed Proton boundary (lib/email/senderCapacity.ts),
// which admits exactly two purposes besides sign-in codes (notify:dm, notify:mention), only
// from this mailbox, only to one verified team member, with their own allowance and a
// one-notice-until-read debounce. The message text is never part of a notice.
const FROM = 'Soullab Team <noreply@soullab.life>';
const REPLY_TO = 'support@soullab.life';
const SITE = 'https://soullab.life';
const TEAM_URL = `${SITE}/team`;
const MANAGE_URL = `${SITE}/team/notifications`;
// One-click path to the consent surface (improves deliverability + honours opt-out).
const UNSUBSCRIBE_HEADERS = { 'List-Unsubscribe': `<${MANAGE_URL}>` };

/** A member who used Team Soullab this recently already sees the message; send no email. */
const ACTIVE_WINDOW_MINUTES = 5;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** A display name safe for a subject line and for text: single line, bounded. */
function cleanName(value: string): string {
  // Control characters and line/paragraph separators become spaces; \s also folds runs of them.
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

function manageFooterHtml(): string {
  return `<p style="margin-top:24px;color:#999;font-size:12px;">You're receiving this because notifications are on for your Team Soullab account. <a href="${MANAGE_URL}">Manage your notifications</a>.</p>`;
}
function manageFooterText(): string {
  return `\n\n—\nManage your notifications: ${MANAGE_URL}`;
}

/** Was this member in Team Soullab within the active window? Errors propagate (no send). */
async function wasRecentlyActive(memberId: string): Promise<boolean> {
  const res = await query<{ active: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM team_presence
        WHERE member_id = $1 AND last_seen_at > NOW() - ($2::int * INTERVAL '1 minute')
     ) AS active`,
    [memberId, ACTIVE_WINDOW_MINUTES]
  );
  return res.rows[0]?.active === true;
}

async function displayName(memberId: string, fallback: string): Promise<string> {
  const res = await query<{ name: string | null; username: string }>(
    `SELECT name, username FROM members WHERE id = $1`,
    [memberId]
  );
  const row = res.rows[0];
  return cleanName(row?.name || row?.username || '') || fallback;
}

interface NoticeParams {
  purpose: TeamNoticePurpose;
  recipientId: string;
  recipientEmail: string;
  recipientName: string;
  conversationId: string;
  /** "Kelly sent you a message in Team Soullab" — who and where, never message text. */
  headline: string;
  openUrl: string;
  triggerRef: string;
}

async function sendNotice(
  p: NoticeParams
): Promise<{ success: boolean; failureKind?: string; providerCode?: string }> {
  const conversationKey = teamNoticeConversationKey(p.purpose, p.conversationId);
  const greeting = cleanName(p.recipientName) || 'there';
  return sendEmail({
    purpose: p.purpose,
    triggerType: 'route',
    triggerRef: p.triggerRef,
    from: FROM,
    replyTo: REPLY_TO,
    to: p.recipientEmail.trim().toLowerCase(),
    memberId: p.recipientId,
    correlationId: conversationKey,
    idempotencyKey: teamNoticeIdempotencyKey(p.purpose, p.recipientId, conversationKey),
    subject: p.headline,
    headers: UNSUBSCRIBE_HEADERS,
    html: `
        <p>Hi ${escapeHtml(greeting)},</p>
        <p>${escapeHtml(p.headline)}.</p>
        <p><a href="${escapeHtml(p.openUrl)}">Open Team Soullab</a></p>
        ${manageFooterHtml()}
      `,
    text: `Hi ${greeting},\n\n${p.headline}.\n\nOpen Team Soullab: ${p.openUrl}${manageFooterText()}`,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// DM NOTIFICATION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Email a short notice when a DM is received. Who and where only; never the message.
 * At most one notice per conversation until the recipient reads it (enforced at the
 * mail boundary), none if they were just in Team Soullab, none if they turned it off.
 * Fire-and-forget: caller must attach .catch(() => {}).
 */
export async function notifyDMRecipient(
  dmThreadId: string,
  senderId: string,
  _messageBody: string
): Promise<void> {
  try {
    if (!UUID_RE.test(dmThreadId)) return;

    // Get the other participant
    const recipientResult = await query<{ member_id: string }>(
      `SELECT member_id FROM team_dm_members
       WHERE dm_thread_id = $1 AND member_id != $2`,
      [dmThreadId, senderId]
    );
    const recipientId = recipientResult.rows[0]?.member_id;
    if (!recipientId) return;

    // Consent gate: respect the recipient's dm_received / email preference.
    if (!(await resolveNotificationPreference(recipientId, 'dm_received', 'email'))) return;

    // Get recipient email + name
    const recipientData = await query<{ email: string | null; name: string | null; username: string }>(
      `SELECT email, name, username FROM members WHERE id = $1`,
      [recipientId]
    );
    const recipient = recipientData.rows[0];
    if (!recipient?.email) return;

    // Already in Team Soullab: the message is in front of them.
    if (await wasRecentlyActive(recipientId)) return;

    const senderName = await displayName(senderId, 'Someone');

    await reportIfRefused('notify:dm', await sendNotice({
      purpose: 'notify:dm',
      recipientId,
      recipientEmail: recipient.email,
      recipientName: recipient.name || recipient.username,
      conversationId: dmThreadId,
      headline: `${senderName} sent you a message in Team Soullab`,
      openUrl: `${TEAM_URL}/dm/${dmThreadId.toLowerCase()}`,
      triggerRef: 'team/notifyDM',
    }));
  } catch {
    // Silent — never surface notification errors to callers
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// THREAD REPLY NOTIFICATION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Thread-reply EMAIL is not live. The managed mail boundary admits only DM and mention
 * notices, and the founder opened only those; replies stay in the in-app badge. This
 * makes no send attempt (and the settings panel shows the switch as unavailable), so
 * nothing claims to be on that never sends. Kept as the call site for ChannelService.
 */
export async function notifyThreadReply(
  _channelId: string,
  _parentMessageId: string,
  _senderId: string,
  _messageBody: string
): Promise<void> {
  return;
}

// ─────────────────────────────────────────────────────────────────────────────
// CHANNEL MENTION NOTIFICATION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Email a short notice when a channel message @mentions someone. Who and where only;
 * never the message. Same debounce, presence and consent rules as DMs. Channel-wide
 * activity email is not live and is not attempted here.
 * Fire-and-forget: caller must attach .catch(() => {}).
 */
export async function notifyChannelMentions(
  channelId: string,
  senderId: string,
  messageBody: string
): Promise<void> {
  try {
    if (!UUID_RE.test(channelId)) return;

    // Parse @username mentions
    const mentionPattern = /@(\w+)/g;
    const usernames: string[] = [];
    let match: RegExpExecArray | null;
    while ((match = mentionPattern.exec(messageBody)) !== null) {
      usernames.push(match[1]);
    }
    if (usernames.length === 0) return;

    // Get channel name + slug (the slug is the page address)
    const channelData = await query<{ name: string; slug: string | null }>(
      `SELECT name, slug FROM team_channels WHERE id = $1`,
      [channelId]
    );
    const channelName = cleanName(channelData.rows[0]?.name ?? '') || 'a channel';
    const slug = channelData.rows[0]?.slug;
    const openUrl = slug && /^[A-Za-z0-9_-]+$/.test(slug) ? `${TEAM_URL}/${slug}` : TEAM_URL;

    const senderName = await displayName(senderId, 'Someone');

    // VOLUME GUARD. One chat message with N mentions would otherwise be N emails, and
    // nothing upstream bounds N. Deduplicated first: `@alice @alice` is one person.
    const unique = [...new Set(usernames)];
    const targets = unique.slice(0, MAX_MENTION_FANOUT);
    if (unique.length > targets.length) {
      // NO SILENT CAP.
      console.warn(
        `[team/notify] mention fan-out of ${unique.length} exceeds MAX_MENTION_FANOUT=${MAX_MENTION_FANOUT}; ` +
          `notifying ${targets.length}, DROPPING ${unique.length - targets.length}.`
      );
    }

    for (const username of targets) {
      try {
        const memberData = await query<{ id: string; email: string | null; name: string | null; username: string }>(
          `SELECT id, email, name, username FROM members WHERE username = $1`,
          [username]
        );
        const member = memberData.rows[0];

        // Skip if not found, no email, or is the sender
        if (!member || !member.email || member.id === senderId) continue;

        // Consent gate: respect the mentioned member's mentioned / email preference.
        if (!(await resolveNotificationPreference(member.id, 'mentioned', 'email'))) continue;

        // Already in Team Soullab: the mention is in front of them.
        if (await wasRecentlyActive(member.id)) continue;

        const sent = await sendNotice({
          purpose: 'notify:mention',
          recipientId: member.id,
          recipientEmail: member.email,
          recipientName: member.name || member.username,
          conversationId: channelId,
          headline: `${senderName} mentioned you in #${channelName}`,
          openUrl,
          triggerRef: 'team/notifyMentions',
        });

        await reportIfRefused('notify:mention', sent);

        // A transport-wide refusal fails for every remaining mention too.
        // Continuing would hammer a provider that is refusing everything.
        if (!sent.success && TRANSPORT_WIDE_FAILURES.has(sent.failureKind ?? '')) {
          console.error(
            `[team/notify] ABORTING mention fan-out — failureKind=${sent.failureKind} is transport-wide.`
          );
          break;
        }
      } catch {
        // Per-mention failure is silent — continue to next mention
      }
    }
  } catch {
    // Silent — never surface notification errors to callers
  }
}
