# Studio Field · day-state migration — independent review plan (2026-12-10)

**Authority:** founder instruction "merge and deploy" (2026-12-10) for PR #2642, Studio Field
Phase 1. This plan governs only the review of the one production-pending migration. It
confers no other authority.

**Old reader (running in production):** `92d9233d94b3a8c0d7787922edd6f9285b312580`
**Target reader:** the commit that contains this plan (old reader + merge of PR #2642, carrying both of today's security releases).
**Deploy lane:** `scripts/deploy-production.sh deploy <target>` — migrate while the old
reader is live, then swap to the target reader.

## Production-pending migration (exactly one)

`database/migrations/20261210000001_field_day_state.sql`

It is additive: it creates one new table, `field_day_state` (a practitioner's own
day-scoped inner weather, custom words, inspiration line and quote index), with a foreign
key to `practitioners(id)` `ON DELETE CASCADE` and `UNIQUE (practitioner_id, day)`. It
alters no existing table, column, row or constraint. It runs in its own transaction with
`SET LOCAL lock_timeout = '5s'`.

Harness observations, read-only, 2026-12-10:

- production `practitioners.id` is `uuid`; `field_day_state` does not yet exist;
- on a throwaway PostgreSQL 17 database with a minimal `practitioners(id uuid)` table the
  migration applied, re-applied (no-op via `IF NOT EXISTS`), accepted an insert, and the
  row was removed when its practitioner was deleted;
- a scripted local walk of the target against an empty test database exercised the new
  route's GET and PUT.

## Minimum physical Reads

Target paths (bundle root):

- `docs/programme/STUDIO_FIELD_DAY_STATE_MIGRATION_REVIEW_PLAN_2026-12-10.md` (this plan)
- `MIGRATION_COMPATIBILITY_CONTEXT.json`
- `database/migrations/20261210000001_field_day_state.sql`
- `app/api/studio/field/day/route.ts` (the only target code that reads or writes the table)
- `app/studio/field/page.tsx`
- `scripts/run-sql-migrations.sh`

Old reader paths (under `old-reader/<old reader SHA>/`):

- `app/studio/field/page.tsx` — the old Field page, which keeps this state in browser
  storage only and has no server route for it
- `app/api/studio/field/attention/route.ts` — a representative old Field route, for
  confirming the old reader never names `field_day_state` (harness-observed by repository
  search; record as a limitation if you rely on it)

## Independent review questions

1. Is the migration additive only? Does it alter, drop or rewrite any existing table,
   column, row or constraint?
2. Will it apply on production PostgreSQL (FK type to `practitioners(id)` uuid,
   `gen_random_uuid()`, `IF NOT EXISTS` idempotency, the transaction and lock timeout)?
3. Old-reader compatibility in the migrate→swap window: the old reader does not know the
   new table. Can any old-reader read or write fail because the table exists?
4. Does any constraint block practitioner or member deletion (`ON DELETE` behaviour)?
5. Failure prefixes: if the migration fails part-way, what state can production be left
   in, and is the old reader compatible with it?
6. Is a rollback needed for a code rollback? (The plan's position: no — the table is
   additive and unused by the old reader, so reverting the code can leave it in place.)
7. Data handling: the table holds person-authored text (weather words, an inspiration
   line). Is it scoped to its practitioner only, with no team sharing and no path that
   exposes one practitioner's row to another in `app/api/studio/field/day/route.ts`?

APPROVED, REVISE and BLOCKED are all lawful verdicts.
