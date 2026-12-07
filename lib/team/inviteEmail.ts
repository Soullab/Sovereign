/**
 * Co-Lab invitation email bodies. Pure functions so the escaping can be tested.
 *
 * `message` and `inviterName` are member-supplied. They are interpolated into HTML, so they are
 * escaped here; nothing member-supplied reaches the markup raw.
 */

export function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const MAX_INVITE_NOTE_CHARS = 500;
export const MAX_INVITER_NAME_CHARS = 80;

/** The inviter's display name as used in mail: one line, at most 80 characters. */
export function mailSafeName(value: string): string {
  return Array.from(oneLine(String(value))).slice(0, MAX_INVITER_NAME_CHARS).join('');
}

/** A subject must be one line: collapse any line breaks a display name could carry. */
function oneLine(value: string): string {
  return value.replace(/[\r\n\u2028\u2029]+/g, ' ').trim();
}

const NOTE_STYLE = 'color:#666;font-style:italic;';
const BUTTON_STYLE =
  'display:inline-block;margin-top:16px;padding:12px 24px;background:#f59e0b;color:#000;text-decoration:none;border-radius:8px;font-weight:600;';

function noteHtml(message?: string | null): string {
  return message ? `<p style="${NOTE_STYLE}">"${escapeHtml(message)}"</p>` : '';
}

export function buildNewInviteEmail(args: {
  inviterName: string;
  message?: string | null;
  acceptUrl: string;
}): { subject: string; html: string; text: string } {
  const name = mailSafeName(args.inviterName);
  return {
    subject: `${name} invited you to Soullab`,
    text: [
      `${name} has invited you to join the Soullab team workspace.`,
      ...(args.message ? ['', `"${args.message}"`] : []),
      '',
      `Accept the invitation: ${args.acceptUrl}`,
      '',
      'This link expires in 7 days. Opening it does not change anything until you accept.',
    ].join('\n'),
    html: `
        <div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:32px;">
          <h2 style="color:#d4b896;">You're invited to Soullab</h2>
          <p>${escapeHtml(name)} has invited you to join the Soullab team workspace.</p>
          ${noteHtml(args.message)}
          <a href="${escapeHtml(args.acceptUrl)}" style="${BUTTON_STYLE}">
            Accept invitation
          </a>
          <p style="color:#999;font-size:12px;margin-top:24px;">Link expires in 7 days.</p>
        </div>
    `,
  };
}

export function buildExistingMemberEmail(args: {
  inviterName: string;
  message?: string | null;
  signinUrl: string;
}): { subject: string; html: string; text: string } {
  const name = mailSafeName(args.inviterName);
  return {
    subject: `${name} added you to the Soullab Co-lab`,
    text: [
      `${name} added you to the Soullab team workspace.`,
      ...(args.message ? ['', `"${args.message}"`] : []),
      '',
      'You already have a Soullab account. Sign in to join the conversation:',
      args.signinUrl,
    ].join('\n'),
    html: `
          <div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:32px;">
            <h2 style="color:#d4b896;">You're in the Soullab Co-lab</h2>
            <p>${escapeHtml(name)} added you to the Soullab team workspace.</p>
            ${noteHtml(args.message)}
            <p>You already have a Soullab account — just sign in to join the conversation.</p>
            <a href="${escapeHtml(args.signinUrl)}" style="${BUTTON_STYLE}">
              Sign in to Soullab
            </a>
          </div>
      `,
  };
}
