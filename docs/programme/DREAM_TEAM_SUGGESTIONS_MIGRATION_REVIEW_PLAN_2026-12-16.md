# Dream Team Suggestions · team_suggestions migration — independent review plan (2026-12-16)

**Authority:** founder approval 2026-12-16 to build the Dream Team "Suggestions" area
("yes") and to ship it ("Yes, ship 01e0a4387"; the target below is that commit plus this plan
and one migration correction, named to the founder before deploy). This plan governs only the
review of the one production-pending migration. It confers no other authority.

**Old reader (running in production):** `825a7a1395eec2cb60af55d035dfafa05b373d7a`
**Target reader:** the commit that contains this plan (old reader + the Suggestions area).
**Deploy lane:** `scripts/deploy-production.sh deploy <target>` — migrate while the old
reader is live, then swap to the target reader.

## Production-pending migration (exactly one)

`database/migrations/20261216000001_team_suggestions.sql`

It is additive: it creates one new table, `team_suggestions`, and one index. Columns:
`member_id` (author, FK `members(id)` `ON DELETE CASCADE`), `kind` and `status` (CHECK
enums), `body` (CHECK 1–2000 characters), `created_at`, `status_set_at`, `status_set_by`
(FK `members(id)` `ON DELETE SET NULL`). It alters no existing table, column, row or
constraint. It runs in its own transaction with `SET LOCAL lock_timeout = '5s'`.

Harness observations, 2026-12-16:

- on a throwaway PostgreSQL 17 database with a minimal `members(id uuid)` table the
  migration applied, re-applied as a no-op (`IF NOT EXISTS`), accepted an insert; deleting
  the status setter set `status_set_by` to NULL; deleting the author removed the row; the
  rollback dropped the table;
- production `members.id` is `uuid`; `team_suggestions` does not yet exist (read-only check);
- target route and storage tests pass (jest, mocked database).

## Minimum physical Reads

Target paths (bundle root):

- `docs/programme/DREAM_TEAM_SUGGESTIONS_MIGRATION_REVIEW_PLAN_2026-12-16.md` (this plan)
- `MIGRATION_COMPATIBILITY_CONTEXT.json`
- `database/migrations/20261216000001_team_suggestions.sql`
- `database/migrations/20261216000001_team_suggestions_rollback.rollback`
- `lib/marketing/suggestions.ts` (the only target code that reads or writes the table)
- `app/api/admin/marketing-roadmap/route.ts` (the route that calls it)
- `scripts/run-sql-migrations.sh`

Old reader paths (under `old-reader/825a7a1395eec2cb60af55d035dfafa05b373d7a/`):

- `app/api/admin/marketing-roadmap/route.ts` — the old workspace route, for confirming it
  never names `team_suggestions`
- `app/admin/marketing-roadmap/page.tsx` — the old workspace page

## Independent review questions

1. Is the migration additive only? Does it alter, drop or rewrite any existing table,
   column, row or constraint?
2. Will it apply on production PostgreSQL (FK type to `members(id)` uuid,
   `gen_random_uuid()`, `IF NOT EXISTS` idempotency, the transaction and lock timeout)?
3. Old-reader compatibility in the migrate→swap window: the old reader does not know the
   new table. Can any old-reader read or write fail because the table exists?
4. Does any constraint block member deletion (`ON DELETE` behaviour of both foreign keys)?
5. Failure prefixes: if the migration fails part-way, what state can production be left
   in, and is the old reader compatible with it?
6. Is a rollback needed for a code rollback? (The plan's position: no — the table is
   additive and unused by the old reader, so reverting the code can leave it in place.)
7. Data handling: the table holds team-authored text visible to every workspace member.
   Do `lib/marketing/suggestions.ts` and the route take the author only from the signed-in
   session, restrict status changes to the founder, refuse the shared admin password, and
   expose no member identifier or email beyond a display name?

APPROVED, REVISE and BLOCKED are all lawful verdicts.
