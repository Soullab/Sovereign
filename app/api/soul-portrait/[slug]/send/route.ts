export const dynamic = 'force-dynamic';

/**
 * POST /api/soul-portrait/[slug]/send — practitioner (owner) only. Path B Gate 4.
 *
 * The send crossing: turns an owner's DRAFT into a delivered portrait a
 * non-member can receive.
 *   1. Requires the practitioner's explicit attestation that the subject
 *      consented (verbal/written) — consent is RECORDED, never inferred.
 *   2. Appends the consent event to the soul_portrait_consents ledger and
 *      publishes the row (write-once from then on).
 *   3. Returns the recipient link; optionally emails it via the
 *      practitioner's EmailRouter (Soullab SMTP, founder-approved practitioners only;
 *      `emailStatus` reports sent | awaiting_approval | failed).
 *
 * Refusals: minors (guardian flow is a separate crossing — fails closed);
 * missing attestation; non-owner (store scoping → 404); an email to an address
 * other than the one that first received the portrait, without a fresh
 * attestation (recipient lock → 409; lib/soulPortrait/recipientLock.ts).
 */

import { NextRequest, NextResponse } from 'next/server';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { getOwnedPortraitBySlug, publishOwnedPortrait } from '@/lib/soulPortrait/portraitStore';
import { recordPortraitConsent } from '@/lib/soulPortrait/consentRecord';
import { isPortraitConsentLive } from '@/lib/soulPortrait/consentAccess';
import { EmailRouter } from '@/lib/comms/emailRouter';
import { redactEmails } from '@/lib/privacy/redactEmails';
import { query } from '@/lib/db/postgres';
import { getCurrentPractitioner } from '@/lib/auth/getCurrentPractitioner';
import { checkPortraitRecipient, type RecipientLockDecision } from '@/lib/soulPortrait/recipientLock';

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://soullab.life';

export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const memberId = await getMemberIdFromRequest(request);
  if (!memberId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { slug } = await params;

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const portrait = await getOwnedPortraitBySlug(slug, memberId);
  if (!portrait) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Minor hard rule: the guardian consent flow is not wired for delivery — fail closed.
  if (portrait.subjectIsMinor || (portrait.immutableText as any)?.person?.isMinor) {
    return NextResponse.json(
      { error: 'Portraits of minors cannot be sent — guardian consent flow not yet available.' },
      { status: 403 },
    );
  }

  const alreadyLive = await isPortraitConsentLive(portrait.id);

  if (!alreadyLive) {
    // First send requires the attestation; a re-send of a live portrait does not.
    if (body.consentAttested !== true) {
      return NextResponse.json(
        { error: 'consent_attestation_required', message: 'Confirm the recipient has consented to receive this portrait.' },
        { status: 400 },
      );
    }
    const consentSource = body.consentSource === 'written' ? 'written' : 'verbal';
    const liveness = await recordPortraitConsent({
      portraitId: portrait.id,
      actorType: 'subject',
      actorMemberId: portrait.subjectMemberId,
      action: 'set',
      consentSource,
      flags: { portrait_read: true, recorded_by: memberId },
    });
    if (!liveness.live) {
      return NextResponse.json({ error: 'consent_not_live', reason: liveness.reason }, { status: 409 });
    }
  }

  // Recipient lock (founder ruling 2026-12-05): an email may go only to the address that first
  // received this portrait, unless the practitioner attests consent for a new address now.
  const recipientEmail = typeof body.recipientEmail === 'string' ? body.recipientEmail.trim() : '';
  let recipientLock: RecipientLockDecision | undefined;
  if (recipientEmail) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
      return NextResponse.json({ error: 'invalid_recipient_email' }, { status: 400 });
    }
    recipientLock = await checkPortraitRecipient({
      portraitId: portrait.id,
      recipientEmail,
      // First send: the consent attestation checked above covers this address. Re-send: only an
      // explicit per-address flag counts — the panel sends consentAttested=true on every re-send,
      // so trusting it would let the lock follow any address.
      attested: !alreadyLive ? true : body.recipientConsentAttested === true,
      memberId,
    });
    if (recipientLock === 'attestation_required') {
      return NextResponse.json(
        {
          error: 'recipient_attestation_required',
          message: 'This portrait can only be emailed to the person who received it. To send it to this address, confirm this recipient has consented.',
        },
        { status: 409 },
      );
    }
  }

  const published = await publishOwnedPortrait(portrait.id, memberId);
  if (!published) return NextResponse.json({ error: 'publish_failed' }, { status: 500 });

  const path = `/soul-portrait/view/${published.slug}`;
  const url = `${BASE_URL}${path}`;
  const subjectName: string = (published.immutableText as any)?.person?.name || 'Soul Portrait';

  let emailed = false;
  let emailStatus: 'sent' | 'awaiting_approval' | 'deferred' | 'failed' | undefined;
  let emailError: string | undefined;
  if (recipientEmail && recipientLock === 'unavailable') {
    // Fail closed: without a working recipient check, no email goes out. The link still works.
    emailStatus = 'failed';
    emailError = 'The email was not sent because the recipient check is unavailable. Share the link directly.';
  } else if (recipientEmail) {
    const personalNote = typeof body.message === 'string' ? body.message.trim().slice(0, 2000) : '';
    // The grant is keyed by practitioners.id, not members.id.
    const practitioner = await getCurrentPractitioner(request);
    // Replies go to the practitioner's own address (the sender is always Soullab's mailbox).
    const replyTo: string | undefined = practitioner
      ? (await query(`SELECT email FROM practitioners WHERE id = $1`, [practitioner.practitionerId])
          .catch(() => ({ rows: [] as Array<{ email?: string }> }))).rows[0]?.email || undefined
      : undefined;
    const router = new EmailRouter(practitioner?.practitionerId ?? '');
    const result = practitioner ? await router.send(
      {
        to: recipientEmail,
        toName: typeof body.recipientName === 'string' ? body.recipientName.trim() || undefined : undefined,
        purpose: 'practitioner:soul-portrait',
        sourceRef: published.slug,
        triggerType: 'route',
        triggerRef: 'soul-portrait/send',
        subject: `A Soul Portrait for ${subjectName}`,
        bodyText: [
          `A Soul Portrait has been prepared for ${subjectName}.`,
          `This portrait was created as a reflection and offering for you. There is no right way to engage it.`,
          personalNote ? `\n${personalNote}\n` : '',
          `Read it here, in your own time:\n${url}`,
          `\nThis link is private and unlisted — it was made for you.`,
        ].join('\n'),
        bodyHtml: `
          <div style="font-family: Georgia, serif; max-width: 560px; margin: 0 auto; color: #2a2a2a; line-height: 1.6;">
            <p>A Soul Portrait has been prepared for <strong>${escapeHtml(subjectName)}</strong>.</p>
            <p>This portrait was created as a reflection and offering for you. There is no right way to engage it.</p>
            ${personalNote ? `<blockquote style="border-left: 3px solid #C9A227; margin: 16px 0; padding: 4px 16px; color: #444;">${escapeHtml(personalNote)}</blockquote>` : ''}
            <p style="margin: 28px 0;">
              <a href="${url}" style="background: #1A2F24; color: #EAF2EC; padding: 12px 24px; text-decoration: none; border-radius: 6px;">Read your Soul Portrait</a>
            </p>
            <p style="font-size: 13px; color: #777;">This link is private and unlisted — it was made for you.</p>
          </div>`,
      },
      { fromName: practitioner.practitionerName, replyTo },
    ) : { success: false as const, status: 'failed' as const, provider: 'soullab' as const, id: undefined, error: 'Only a practitioner account can email a portrait link.' };
    emailed = result.success;
    emailStatus = result.status;
    if (!result.success) emailError = result.error;
    // Evidence trail: "accepted" = the SMTP server took the message and issued an id.
    console.log('[soul-portrait/send] email', {
      accepted: result.success,
      id: result.id ?? null,
      provider: result.provider,
      ...(result.error ? { error: redactEmails(result.error) } : {}),
    });
  }

  return NextResponse.json({
    ok: true,
    url,
    path,
    slug: published.slug,
    publishedAt: published.publishedAt,
    emailed,
    ...(emailStatus ? { emailStatus } : {}),
    ...(emailError ? { emailError } : {}),
  });
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
