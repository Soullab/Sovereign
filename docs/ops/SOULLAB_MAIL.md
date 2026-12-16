# Soullab Mail

Provider-independent transactional email. Application code calls one API;
vendors sit behind an adapter and are replaceable.

```
  application code
        │
        ▼
  lib/email/sendEmail.ts        ← policy: classification, lanes, logging, truth
        │
  lib/email/providers/          ← the ONLY place a vendor SDK is imported
        │
  ┌─────┴─────┐
  ▼           ▼
Resend      Memory (dev/test)     [SES, Postmark: adapters not yet written]
```

## Sending

```ts
import { sendEmail, SENDERS } from '@/lib/email/sendEmail';

const result = await sendEmail({
  purpose: 'auth:email-code',       // required — determines the lane
  from: SENDERS.noreply,
  to: member.email,
  subject: 'Your sign-in code',
  html, text,
  correlationId: requestId,          // optional — ties the send to its cause
  idempotencyKey: `AUTH_CODE:${tokenId}`,
  metadata: { surface: 'signin' },
});

if (!result.success) { /* result.failureKind, result.retryable, result.ourFault */ }
```

`sendEmail` **never throws**. It returns a typed result. A caller that does not
inspect `result.success` is reporting refusals as sends — that is the entire bug
class this subsystem exists to remove.

## Lanes

| Lane | Meaning | Examples |
|------|---------|----------|
| P0 | identity — a member cannot sign in without it | `auth:*`, `security:notice` |
| P1 | access — invitations, service notices | `invite:*`, `system:alert` |
| P2 | transactional — notifications, reminders, reports | `notify:*`, `reminder:*`, `portal:*` |
| P3 | bulk — broadcast, campaigns | `broadcast:*` |

Lanes are resolved in `lib/email/purpose.ts`: exact purpose → family prefix →
`P2` default. **An unregistered purpose can never resolve to P0** — otherwise the
protected lane would be reachable by anything that forgot to register.

Declaring a lane classifies a send. It does not meter it. Per-lane budgets and
reserved P0 capacity are built on this classification; they are not yet built.

## Failure classification

`SendFailureKind` is what a caller branches on; `providerCode` is the vendor's
raw error name, kept verbatim for operators.

| Kind | Ours? | Retryable? |
|------|-------|-----------|
| `quota_exceeded` | yes | no |
| `rate_limited` | yes | yes |
| `provider_auth` | yes | no |
| `provider_config` | yes | no |
| `invalid_recipient` | **no** | no |
| `provider_error` | yes | no |
| `not_configured` | yes | no |
| `exception` | yes | yes |

Unattributed failures are **ours** by construction. `invalid_recipient` is the
only class that tells a member their own address is wrong, so it is the only one
requiring evidence that names the recipient.

## Admitted purposes on managed SMTP

The managed mailbox (`noreply@soullab.life`) admits three kinds of mail. Each has its own
admission and its own budget; none can spend another's.

| Purpose | Admission | Budget | Lock |
|---------|-----------|--------|------|
| `auth:email-code` | `senderCapacity.ts` | 30/min, 500/day (sign-in) | `(1179796564, 1)` |
| `practitioner:*` | `practitionerMailCapacity.ts` | per practitioner + global | `(1179796564, 2)` |
| `invite:team` | `teamInviteMailCapacity.ts` | below | `(1179796564, 3)` |

Every other purpose (including every other `invite:*`) is refused on managed SMTP.

### `invite:team` (Co-Lab invitations)

- **Never touches sign-in.** It reads and writes only `team_invite_mail_reservations`; it never
  reads `auth_email_challenges` or takes the sign-in lock, so a burst of invitations cannot use up
  sign-in capacity.
- **Limits** (constants in `teamInviteMailCapacity.ts`): 5/min and 50/day overall, 20/day per
  inviter, 20/day per Co-Lab, and per invitation at most 1 email per 24 hours and 3 in total.
  Counting happens only after the advisory lock is held, in the same transaction as the insert.
- **A reservation counts even if the provider then fails** (the same rule as sign-in). After a
  provider failure the invitation cannot be re-emailed for 24 hours; the inviter shares the link.
  The permanent 3-per-invite cap has its own code (`team_invite_limit_reached`) so the screen can
  say "share the link instead", while daily and per-minute limits say "try again later".
- **Authorization is re-checked at send time**: the invitation exists, is pending, unexpired, for
  that Co-Lab and for that exact recipient, and the sender is currently an owner/admin of that
  Co-Lab.
- **The founder approves each Co-Lab once** (table `colab_invite_mail_grants`, founder-only API
  `/api/founder/colab-invite-mail`, screen under the founder console). Checked inside the locked
  transaction. An unapproved or revoked Co-Lab is refused with `team_invite_colab_not_approved`
  (not a transport-wide kind): the invitation is still created and the inviter shares the link.
- **Everyone is invited the same way.** An existing account holder gets the same pending invitation
  and the same email as anyone else and joins the Co-Lab only by accepting it. The API never looks
  up whether an address has an account, and its response has the same shape either way.
- **New people sign up the normal way**: email code to the invited address, the ordinary account
  creation, then back to the invite to accept (which requires a signed-in member whose email matches
  the invitation). The old token-only register route is closed (410).
- **Privacy**: reservations hold ids and timestamps only. No address, subject or body.
- **Fails closed**: a database error means no provider call.
- **Refusals are not outages.** Limit hits are `rate_limited`; everything else refused here is
  `provider_error`. Codes: `team_invite_rate_limited`, `team_invite_duplicate`,
  `team_invite_limit_reached`, `team_invite_colab_not_approved`, `team_invite_not_sendable`,
  `team_invite_scope_refused`, `team_invite_capacity_unavailable`.
  None is a transport-wide kind, so none pages "email transport down".
- **What the inviter is told** (`POST /api/team/invite`): `inviteCreated`, plus `delivery` =
  `accepted` (the provider accepted it for sending, not "delivered"), `unconfirmed` (a transport
  exception: whether it went out is unknown), `failed`, `refused`, `rate_limited` or
  `duplicate_suppressed` (an email for this invite was already attempted in the last 24 hours), with `inviteUrl` and `expiresAt` so the link can be
  copied and sent by hand when the email did not go. Responses carrying `inviteUrl` are
  `Cache-Control: private, no-store`. The note is limited to 500 characters (400 above that) and the
  inviter's name is truncated to 80 characters in mail. Invitation mail carries a plain-text part.
- **Receiving the email grants nothing.** Registering through the link is closed (the register
  route answers 410 and creates nothing). A person joins only by signing in, or creating an account
  the normal way, with the invited address and then accepting; accepting is one atomic step that
  re-checks expiry, that the invite is still unused, the email match and that the inviter can still
  invite to that Co-Lab. A Co-Lab owner/admin (or a global admin) can revoke a pending invitation,
  which stops its link working everywhere.
- **Revoke then re-invite makes a new invitation id**, so the per-invite caps (1 per 24 hours, 3 in
  total) start again. The per-inviter, per-Co-Lab and global limits still bind, and they are what
  bounds this.
- **Recipient-side SMTP rejections** (for example "Recipient address rejected: Domain not found",
  "user unknown", "mailbox unavailable") are classified for `invite:team` only as a per-recipient
  failure (`invalid_recipient`), never as sender configuration, so they do not page "email
  transport down". Sign-in and practitioner mail keep their existing classification.
- The public invite lookup (`GET /api/team/invite/[token]`) returns a masked address only, never
  from a cache.

A separate sender address for invitations would need its own mailbox and SMTP credential; that is
a configuration decision and is not part of this change.

## Configuration

```
EMAIL_PROVIDER=resend | memory            # default: resend
RESEND_API_KEY=...                        # required by the resend provider
EMAIL_LEDGER_FINGERPRINT_KEY=<64 hex>     # MAIL-02; distinct from auth/session secrets
EMAIL_LEDGER_FINGERPRINT_KEY_VERSION=1    # bump on rotation
```

Two refusals, both deliberate:

- An **unknown** `EMAIL_PROVIDER` throws. A deploy that asked for one provider
  and silently got another is not running what it says it is running.
- `EMAIL_PROVIDER=memory` in production throws. The capture transport contacts
  no vendor, so every send would report success and never leave.

## Observability

Every attempt emits one structured line:

```
[MAIA/email] sent   { purpose, priority, provider, correlationId, from, toRef, domain, status, id }
[MAIA/email] FAILED { purpose, priority, provider, ..., failureKind, providerCode, error }
```

Recipient addresses are never logged — `toRef` is a pseudonymous
`memberRef()` reference; `domain` is kept unredacted for deliverability triage;
`error` is passed through `redactEmails()` because vendors echo the rejected
address back inside their message text.

A failure that affects **every** send (quota, bad key, unverified sender,
unconfigured) additionally emits a greppable emergency line:

```
[MAIA/email] TRANSPORT_DOWN kind=... providerCode=... purpose=...
```

One exception: when the managed sender refuses a purpose other than the
sign-in code (`smtp_scope_refused`, by design), the transport is not down. That
logs `[MAIA/email] REFUSED_BY_DESIGN ...` instead, and the page says "EMAIL
REFUSED BY DESIGN", with its own throttle slot. A refused `auth:email-code` is
a real sign-in outage and keeps `TRANSPORT_DOWN`.

Purpose, lane, correlation id and idempotency key also travel with the message
as provider tags, so the vendor dashboard segments the same way the logs do.

## Delivery ledger (MAIL-02)

Every attempt is recorded in `email_delivery_attempts`, opened **before** the
provider call and settled after.

> **The ledger observes sending; it does not authorize sending.**
> No send path may consult it before calling a provider. A ledger that can gate
> mail is a ledger that can take P0 authentication down. Enforced by
> `lib/email/ledger/__tests__/observes-not-authorizes.test.ts`.

**Two axes, never collapsed:**

| Column | Answers |
|---|---|
| `state` | what do we **know** happened? |
| `failure_class` | **why** did it fail? |

`state` is `attempting` · `accepted` · `indeterminate` · `refused`. A row still
`attempting` long after `created_at` is itself a finding: the process died between
the provider call and the outcome write.

| `SendFailureKind` | `state` |
|---|---|
| — (provider issued a message id) | `accepted` |
| `no_message_id` | `indeterminate` — the vendor said nothing usable |
| `exception` | `indeterminate` — a transport throw may have died *after* the provider acted |
| everything else | `refused` — a known terminal non-send |

`not_configured` records as `refused` (unambiguous, just not a vendor refusal);
`failure_class` preserves the distinction.

**Recipient attribution is keyed HMAC**, never a plain address and never an
unsalted hash. `memberRef()` is right for member ids — a UUID has ~122 bits of
entropy — and wrong for email addresses, whose practical space is small enough to
invert an unsalted digest by dictionary attack. Requires
`EMAIL_LEDGER_FINGERPRINT_KEY` (32+ bytes, distinct from auth/session secrets) and
`EMAIL_LEDGER_FINGERPRINT_KEY_VERSION`. With no key, the fingerprint is `NULL` —
never an unsalted fallback.

**Writes are best-effort and can never fail a send.** The cost is that the ledger
under-reports, hardest when the system is stressed, so dropped writes are counted
out of band (`email_ledger_write_failures_total`) and every query returns it:

```
12,403 sends observed · 7 ledger writes lost     ← honest (isFloor: true)
12,403 total sends                               ← not
```

**Retention:** recipient-level rows deleted after **90 days**, rolled up first into
`email_delivery_monthly` (`month × purpose × lane × provider × state × count`,
**no** fingerprint or member ref) which is kept **13 months**. Run
`scripts/prune-email-ledger.ts` daily.

**Still not suppression.** `idempotency_key` is recorded so repeats are *visible*
(`repeatedIdempotencyKeys()`); nothing is blocked. That is MAIL-03, and it needs
per-lane semantics — a generic `recipient + purpose` rule would suppress a
legitimate second sign-in code and lock a member out.

## Volume guards

| Path | Guard |
|------|-------|
| `lib/team/notifications.ts` mention fan-out | dedup + `MAX_MENTION_FANOUT = 25`, truncation logged, transport-wide abort |
| `lib/email/sendBetaInvite.ts` batch | `MAX_INVITES_PER_BATCH = 100`, truncation logged, transport-wide abort |
| `scripts/send-beta-update-email.ts`, `send-maia-ready-email.ts` | transport-wide abort |

**No silent caps**: every truncation logs what was dropped. A cap that trims
quietly reads as "we covered everything" when it did not.

`idempotencyKey` is currently **identification, not suppression**. Nothing drops
a second send with the same key — that needs the durable ledger, and claiming
deduplication before it exists would be worse than not having it: an auth code
silently suppressed is a member locked out.

## The architectural guard

`lib/email/__tests__/no-direct-provider-imports.test.ts` fails CI if application
code imports a vendor SDK — statically, via `require`, or via dynamic import.
Adding a file to `ALLOWED_VENDOR_IMPORTERS` is a deliberate decision to write a
new adapter, not a way to unblock a caller.

`KNOWN_UNMIGRATED` is separate and is **debt, not architecture**. Its size is
asserted, so the debt is bounded while unpaid.

## Adding a provider (SES, Postmark)

1. Write `lib/email/providers/SesProvider.ts` implementing `EmailProvider`.
2. Register it in `lib/email/providers/index.ts` (`SUPPORTED_PROVIDERS` + `construct`).
3. Add its path to `ALLOWED_VENDOR_IMPORTERS` in the guard test.
4. Map its async delivery events (bounce/complaint/delivery) onto Soullab states
   at the adapter boundary — application code must not learn vendor event names.

Steps 1–3 are code. **Activating** a provider is a separate operational act
requiring credentials, domain authentication, DKIM/SPF/DMARC, quota review and
production verification. It is not authorised by the code landing.
