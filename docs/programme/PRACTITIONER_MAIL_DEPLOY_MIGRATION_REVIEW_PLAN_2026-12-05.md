# PRACTITIONER-MAIL-01 deploy 2026-12-05: review plan for its two migrations

**Date:** 2026-12-05
**Status:** BOUNDED INDEPENDENT REVIEW PLAN. This plan gives no deployment authority by itself.
**Owner record:** Soullab/Sovereign#1908 (founder rulings 2026-12-05: practitioner mail through
Soullab Mail, approved once per practitioner; lower sending limits; portrait emails locked to the
first recipient; Parent Update left off).

**Founder authorization:** Kelly, in session on 2026-12-05.
- Asked to set up the fingerprint key, finish the held screens, and push and deploy, the founder
  answered **"continue with all 3"**, and then, asked whether to start the independent migration
  review, **"Start the review"**.
- That covers an independent review of these two migrations and, if the review is admitted, a full
  deploy of canonical with them.
- An admitted review licenses one migrate-before-swap sequence, for the exact pending set below and
  no other.

**Live old reader:** `9fdf339a8135a5a32027e68780a09773a1c2e970` (`9fdf339a8`).
- Production has run it since 2026-12-05 17:35Z (container created then; deployed by another lane).
- The harness supplies the old reader through the bundle's `MIGRATION_COMPATIBILITY_CONTEXT.json`.
- The deploy lane re-witnesses it immediately before mutation.

## Release candidate scope

The target is the canonical commit that merges PR #2555 (which carries this plan).

First-parent merges on canonical since the old reader, as observed when this plan was written:

| PR | What it touches | Application code? | Migration? |
|---|---|---|---|
| #2545 | Writer's Studio passage-place wording and binding (#1800) | yes | no |
| #2553 | Co-Lab release-gate floor | yes | no |
| #2555 | practitioner mail, portrait recipient lock, Studio and portrait send UI, **these two migrations** and their rollbacks, this plan | yes | **yes** |

If canonical gains further merges before #2555 lands, the harness re-derives the pending set; any
pending migration other than the two below means the review must return `BLOCKED`.

## Exact production-pending set

The production ledger (`schema_migrations`, 614 rows) was read on 2026-12-05 at about 18:40Z and
compared with every `.sql` file in `database/migrations/` on canonical plus #2555. Two migrations are
pending, in this order:

1. `database/migrations/20261205000002_practitioner_mail_grants.sql`
   sha256 `207cdf1bd81538d40b7ee383153b962ef18c679338f2b5f44536759323da6a38`
2. `database/migrations/20261205000003_soul_portrait_recipient_lock.sql`
   sha256 `0c8812aade28bee1def12eff387f2166f98ce07df14715bc808e94869112e70c`

Their rollbacks sit in the same directory with the `.rollback` extension
(`…000002_practitioner_mail_grants_rollback.rollback` sha256
`dcde8046345fc1001ffcbba7b1249e9a7f14581c9bacddbb3888956f7f027d93`;
`…000003_soul_portrait_recipient_lock_rollback.rollback` sha256
`9e5edb70a0e11720821ea67bc8f02c20ecdcd100b2687dc7a2e96e3202bb01a1`).
`scripts/run-sql-migrations.sh` selects only `*.sql`, so the runner never applies them. The reviewer
should confirm that.

## What the migrations do

**1 · `practitioner_mail_grants`.** `BEGIN`, `SET LOCAL lock_timeout = '5s'`, then:
- guard: raises if `practitioners` is missing;
- table `practitioner_mail_grants` (`IF NOT EXISTS`): `practitioner_id uuid` PK, FK
  `practitioners(id) ON DELETE CASCADE`; `status` CHECK in (`approved`,`revoked`); `daily_limit`
  default 20, CHECK 1–500; `approved_by`, `approved_at`, `revoked_at`, `revoked_by`, `updated_at`;
- table `practitioner_mail_reservations` (`IF NOT EXISTS`): `id`, `practitioner_id` FK
  `ON DELETE CASCADE`, `purpose`, `source_ref`, `reserved_at`; two indexes (`IF NOT EXISTS`);
- shape check: raises on an unexpected column set, or if reservations has a recipient, subject or
  body column;
- a table comment; `COMMIT`.

**2 · `soul_portrait_recipient_locks`.** `BEGIN`, `SET LOCAL lock_timeout = '5s'`, then:
- table `soul_portrait_recipient_locks` (`IF NOT EXISTS`): `portrait_id uuid` PK, FK
  `soul_portraits(id) ON DELETE CASCADE`; `recipient_fingerprint` CHECK 64 lowercase hex;
  `key_version` CHECK > 0; `locked_by_member_id` FK `members(id)` (no cascade); `locked_at`,
  `updated_at`;
- shape check: raises if the table has any column beyond those six;
- `COMMIT`.

Neither alters an existing table, drops anything, rewrites a row or backfills. Creating a foreign key
to `practitioners`, `soul_portraits` and `members` takes a `SHARE ROW EXCLUSIVE` lock on each
referenced table for the length of the transaction; judge that against `lock_timeout` (Q1).

## Production facts supplied to the reviewer

Read-only, counts and schema only, taken 2026-12-05 at about 18:40Z. No member content.

- **Database:** PostgreSQL 16.13.
- **Not yet present:** `practitioner_mail_grants`, `practitioner_mail_reservations`,
  `soul_portrait_recipient_locks`.
- **Present:** `practitioners` (25 rows), `soul_portraits` (47 rows, 30 published), `members`,
  `scheduled_sends` (3 rows, 0 pending), `email_delivery_attempts`, `auth_email_challenges`.
- **Id types:** `members.id`, `practitioners.id`, `soul_portraits.id` are all `uuid`.
- **`scheduled_sends`:** columns `id, practitioner_id, author_member_id, channel, recipient_email,
  recipient_name, subject, body, scheduled_for, consent_confirmed, status, attempts, sent_at,
  provider, provider_message_id, last_error, created_at, updated_at`; status CHECK in
  (`pending`,`sent`,`failed`,`canceled`); no user trigger.
- **`soul_portraits`:** one user trigger, `trg_soul_portrait_immutable_text`.
- **Fingerprint key:** `EMAIL_LEDGER_FINGERPRINT_KEY` is set in the running container (length 64,
  version 1; value not read).
- **Ledger:** neither pending file is recorded.

## Deployment ordering (as implemented in `scripts/deploy-production.sh`)

1. Exact target materialization.
2. Build and pre-swap image provenance.
3. Admitted migration review, compatibility and all-prefix compatibility.
4. Exact pending-set re-witness.
5. Exact old-reader re-witness.
6. The migrations run, **while the old reader is live**.
7. Rollback tags and candidate swap.
8. Running provenance, health and smoke tests.

A failed migration must leave the candidate unswapped and the old reader live.

## Independent review questions

1. **Additive and locks.** Establish that neither migration changes an existing table or row. Name
   the lock each FK creation takes on `practitioners`, `soul_portraits` and `members`, and judge
   whether it can block live writers given `lock_timeout = '5s'` and transactions this short.
2. **Lock-timeout law.** Is `lock_timeout` set inside each file's own transaction before any DDL?
   Judge that against how `scripts/run-sql-migrations.sh` invokes each file.
3. **Old reader against the final schema.** The exact old reader must be unaffected by three new
   tables. Confirm by search that no old-reader path references the new names. Read the old-reader
   `app/api/cron/scheduled-sends/route.ts`, `lib/comms/emailRouter.ts`,
   `app/api/soul-portrait/[slug]/send/route.ts` and `lib/email/sendEmail.ts`.
4. **Prefix compatibility.** Prefix 1 is migration 1 alone; prefix 2 is both. Establish that each is
   compatible with the exact old reader still live, including a failure after prefix 1 commits.
5. **Target reader against the final schema.**
   - `lib/email/practitionerMailCapacity.ts`: do its queries use only columns the migration
     creates? Is its advisory lock key `(1179796564, 2)` distinct from the auth budget's
     `(1179796564, 1)` in `lib/email/senderCapacity.ts`? Does every failure path refuse (fail
     closed)?
   - `app/api/founder/practitioner-mail/route.ts`: does approve/revoke write only grant columns, and
     does the GET return counts only, never recipients or content?
   - `app/api/cron/scheduled-sends/route.ts`: is the claim (`FOR UPDATE OF s SKIP LOCKED` plus the
     `updated_at` lease) valid against the production `scheduled_sends` shape above, and does it
     only ever write statuses the CHECK allows?
   - `lib/soulPortrait/recipientLock.ts` and `app/api/soul-portrait/[slug]/send/route.ts`: does the
     lock store only the fingerprint and key version? Is the write separate from `soul_portraits`,
     whose row is write-once after publish?
6. **Effect on members and practitioners.**
   - No practitioner has a grant at deploy time, so every practitioner email waits or is refused
     until the founder approves. Confirm nothing is lost: scheduled rows stay `pending` with
     attempts unchanged.
   - The 30 published portraits have no lock row, so the first email for each after deploy needs a
     fresh per-address consent tick. Confirm that the panel offers it and that the link itself keeps
     working.
7. **Content and privacy boundary.** Neither new table may hold a recipient address, subject or
   body. The fingerprint is a keyed HMAC (`lib/email/ledger/fingerprint.ts`); confirm no unkeyed
   fallback exists. Confirm the founder surface never reads message content.
8. **Erasure.** `practitioner_*` rows cascade with the practitioner; lock rows cascade with the
   portrait. `locked_by_member_id` references `members(id)` **without** cascade. Judge whether that
   can block a member's account deletion (`app/api/members/delete-account/route.ts`) when that
   member locked a portrait they own, and whether the portrait itself is removed first.
9. **Rollback.** Rollback is `scripts/deploy-production.sh rollback` to the previous image, with the
   schema left in place.
   - Judge what the old reader does with the new tables present (Q3).
   - Judge both `.rollback` scripts: do they refuse while rows exist, and drop only their own
     objects? Do they remove the ledger row, and does it matter if not?
10. **Gaps.** Name anything unbounded (for example, reservation rows are never pruned) and say
    whether it matters for this deploy.

A verdict of `REVISE` or `BLOCKED` is lawful and must never be converted into approval.

## Minimum physical Reads

- this plan;
- `MIGRATION_COMPATIBILITY_CONTEXT.json`;
- `database/migrations/20261205000002_practitioner_mail_grants.sql`;
- `database/migrations/20261205000002_practitioner_mail_grants_rollback.rollback`;
- `database/migrations/20261205000003_soul_portrait_recipient_lock.sql`;
- `database/migrations/20261205000003_soul_portrait_recipient_lock_rollback.rollback`;
- `database/migrations/20260116000001_practitioner_portal.sql`;
- `database/migrations/20260619000001_scheduled_sends.sql`;
- `database/migrations/20260702000004_soul_portrait_path_b_foundation.sql`;
- `scripts/deploy-production.sh`;
- `scripts/run-sql-migrations.sh`;
- target `lib/email/practitionerMailCapacity.ts`;
- target `lib/email/senderCapacity.ts`;
- target `lib/email/sendEmail.ts`;
- target `lib/comms/emailRouter.ts`;
- target `lib/email/ledger/fingerprint.ts`;
- target `lib/soulPortrait/recipientLock.ts`;
- target `app/api/cron/scheduled-sends/route.ts`;
- target `app/api/founder/practitioner-mail/route.ts`;
- target `app/api/soul-portrait/[slug]/send/route.ts`;
- target `app/api/members/delete-account/route.ts`;
- exact old-reader `app/api/cron/scheduled-sends/route.ts`;
- exact old-reader `lib/comms/emailRouter.ts`;
- exact old-reader `app/api/soul-portrait/[slug]/send/route.ts`;
- exact old-reader `lib/email/sendEmail.ts`.

Old-reader paths live beneath `old-reader/<exact-old-reader-SHA>/...` in the bundle. Search may help
find files but does not count as coverage.

## Required review JSON

The review carries the ordinary Review-Custody fields: `verdict`, `plan_sha256`, `trace_id` (the
reviewer session id), `reviewer`, `summary`, `findings`, `coverage.files` and `limitations`.

It also carries `migration_compatibility`:
- `instrument = migration-compatibility/v1`;
- `verdict` COMPATIBLE or INCOMPATIBLE;
- the exact full old-reader and target commits;
- `pending` = the two paths with their SHA-256, in order;
- `old_reader_evidence` = the old-reader files read, each with repo path, SHA-256 and trace path;
- `rationale` and `limitations`;
- `failure_prefix_compatibility`, with `instrument = migration-prefix-compatibility/v1`. Its verdict
  may be `ALL_PREFIXES_COMPATIBLE` only if both prefixes are established. It holds exactly **two**
  prefix entries, prefix n bound to the n-th migration's path and SHA-256, each with
  `through_path`, `through_sha256`, `rationale` and `limitations`.

## Existing evidence may inform, not substitute

- **Gates on #2555:** no-Supabase, typecheck no-regression, PHI-log gate and design canon pass. The
  repository has no CI checks on this PR.
- **Tests:** the new suites pass with mocked database calls. Two suites fail identically on the base
  commit and are untouched (`ledger-never-fails-mail.test.ts`, `parseModelJson.test.ts`).
- **Local PostgreSQL (Mac Studio dev database):** both migrations applied cleanly once. A local walk
  with an in-memory mail provider exercised the grant check, the recipient lock (first send, refusal
  of a new address, consent tick, same-address re-send) and the cron claim (a due row sent once; a
  fresh row left for its lease). That was one run, not a concurrency proof.
- **Approval:** the founder authorized this release in session. No independent Class A review of
  #2555's code is claimed beyond what this migration review covers.

## Closing condition

An admitted `APPROVED` review with `COMPATIBLE` and `ALL_PREFIXES_COMPATIBLE` licenses the
migrate-before-swap sequence above, for this exact pending set and no other. It is not a statement
that the migrations or the feature are correct.
