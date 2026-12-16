# Team Soullab email notices · team_notice_reservations migration — independent review plan (2026-12-16)

**Authority:** founder 2026-12-16, "Yes, build email notices", after the plan
`team-message-notices-plan-2026-12-16.md` (kept in the founder's notes, not the repository):
direct-message and @mention notices may pass the managed mail boundary from
`noreply@soullab.life`, naming who wrote and where and never the message text, with their
own allowance separate from sign-in codes. The founder's ship approval for the exact target
commit is asked for separately, after this review. This plan governs only the review of the
one production-pending migration. It confers no other authority.

**Old reader (running in production):** `6f2c599a9` (full SHA in `MIGRATION_COMPATIBILITY_CONTEXT.json`)
**Target reader:** the commit that contains this plan (old reader + the email-notice commits
`1fdbdc62f` and `12a990f2a`, the review plan, and the F1 ruling below).
**Deploy lane:** `scripts/deploy-production.sh deploy <target>` — migrate while the old
reader is live, then swap to the target reader.

## Production-pending migration (exactly one)

`database/migrations/20261216000002_team_notice_reservations.sql` (rollback:
`database/migrations/20261216000002_team_notice_reservations_rollback.rollback`). It:

- creates one new table, `team_notice_reservations` (id, recipient member, purpose limited
  to `notify:dm` / `notify:mention`, a `dm:<uuid>` or `channel:<uuid>` conversation key,
  reserved time), with `IF NOT EXISTS`;
- references `members(id)` with `ON DELETE CASCADE`, so it never blocks account closure;
- adds two indexes (by reserved time; by recipient, conversation and time);
- runs in one transaction with `SET LOCAL lock_timeout = '5s'`.

It stores no message text, subject, email address or name.

Orchestrator evidence (not a substitute for this review): on a throwaway PostgreSQL 16
(pgvector/pgvector:pg16) loaded with production's schema-only definitions of the tables
involved, the migration applied twice without error, the target code's reservation admitted,
suppressed and refused as intended for invented members, deleting a member removed their
rows, and the rollback removed the table. Target suites for email and team notices pass
(jest, mocked database); two suites fail identically on the old reader and are unrelated.

The migration prefix `20261216000002` is unique; `20261216000001_team_suggestions.sql` is
already applied in production.

## Founder disposition of prior review findings

A first independent review of this migration (target `9e5bf373d`) returned APPROVED with one
medium finding, F1: an unreadable email preference (a database error or a malformed row) fell
back to the default, email on, so a member who had turned notices off could be sent one.

**Founder ruling 2026-12-16, given directly: "Skip it."** An outbound notice (email, text) is
skipped whenever the member's choice cannot be read; the in-app badge keeps its default. This
supersedes the earlier "never suppress" rule for outbound channels only. Implemented in
`lib/team/notificationPreferences.ts` with tests in
`lib/team/__tests__/notificationPreferences.test.ts`.

The five low findings are recorded and accepted for this release: the rollback leaves its
`schema_migrations` row (a re-apply needs that row removed by hand); the notice idempotency
key, which carries a member id, appears in server logs and the delivery ledger; the foreign
key to `members` can queue writers for up to the 5s lock timeout; reservation rows are kept
until the member is deleted (a later change is to prune rows older than 30 days); a notice
reserved but refused by SMTP still debounces that conversation until it is read.

## Minimum physical Reads

Target paths (bundle root):

- `docs/programme/TEAM_NOTICE_RESERVATIONS_MIGRATION_REVIEW_PLAN_2026-12-16.md` (this plan)
- `MIGRATION_COMPATIBILITY_CONTEXT.json`
- `database/migrations/20261216000002_team_notice_reservations.sql`
- `database/migrations/20261216000002_team_notice_reservations_rollback.rollback`
- `lib/email/senderCapacity.ts` (the boundary and the only reader/writer of the table)
- `lib/email/sendEmail.ts`
- `lib/email/providers/SmtpProvider.ts`
- `lib/team/notifications.ts`
- `scripts/run-sql-migrations.sh`

Old reader paths (under `old-reader/<old reader SHA>/`):

- `lib/email/senderCapacity.ts` — the old boundary, to confirm it never reads or writes the
  new table and refuses every notice purpose
- `lib/team/notifications.ts` — the old notice sender

## Independent review questions

1. Is the migration additive? Does it alter, drop or rewrite anything that exists?
2. Will it apply on production PostgreSQL 16 (uuid foreign key to `members(id)`,
   `gen_random_uuid()`, the CHECK expressions)? Is it safe to run twice?
3. Old-reader compatibility in the migrate→swap window: can the old reader be affected in
   any way by the new table existing?
4. Member deletion: does any foreign key block or delay deleting a member?
5. Failure prefixes: if the migration fails part-way, what state can production be left in?
6. Is a rollback needed for a code rollback? (The plan's position: no — the old reader never
   touches the table; dropping it while the target reader runs makes notices fail closed.)
7. Does the target code ever put message text, a subject line with message content, or an
   address into the table? Does the boundary still refuse every purpose other than the sign-in
   code and the two notices, and does the sign-in allowance stay separate from the notice
   allowance?

APPROVED, REVISE and BLOCKED are all lawful verdicts.
