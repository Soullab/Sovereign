# Team Library pilot · team_library_pilot migration — independent review plan (2026-12-16)

**Authority:** founder rulings 2026-12-07/08 (MKA knowledge access: pilot collections,
contributors, review copies; founder-only Team Library in MAIA turns) and 2026-12-16
(team access granted, "Everything, now"; all collections may be shared with the team). The
founder's ship approval for the exact target commit is asked for separately, after this
review. This plan governs only the review of the one production-pending migration. It
confers no other authority.

**Old reader (running in production):** `94a4d03c4` (full SHA in `MIGRATION_COMPATIBILITY_CONTEXT.json`)
**Target reader:** the commit that contains this plan (old reader + the Team Library pilot,
merged as `f97b6aa8d`).
**Deploy lane:** `scripts/deploy-production.sh deploy <target>` — migrate while the old
reader is live, then swap to the target reader.

## Production-pending migration (exactly one)

`database/migrations/20261208000001_team_library_pilot.sql`

Production already has `20261205000001_team_library_wu1.sql` applied (tables
`team_library_sources` and `team_library_events`; 0 rows in `team_library_sources`). This
migration, in one transaction with `SET LOCAL lock_timeout = '5s'`:

- adds nullable columns, three CHECK constraints, an index and a write-once identity trigger
  function on the existing `team_library_sources`;
- creates `team_library_collections` (with `maia_readable` and `reader_scope`, default
  `'founder'`, CHECK `founder|team`), `team_library_collection_members` and
  `team_library_collection_items`;
- replaces the CHECK constraint on the existing `team_library_events.action` with a wider
  list that adds the pilot's actions, including `reader_scope_set`.

Harness observations, 2026-12-16 (read-only):

- production PostgreSQL 16.13; `team_library_collections` does not exist; the WU-1 migration
  is recorded in `schema_migrations`;
- the existing WU-1 foreign keys to `members(id)` (`uploaded_by`, `authority_set_by`,
  `team_library_events.member_id`) use the default `NO ACTION`; the new ones follow the same
  pattern;
- target Team Library suites pass (jest, mocked database), as do the voice non-degradation
  gate and the conversation-path tests that touch `maiaOrchestrator` or the between-chat
  route.

## Minimum physical Reads

Target paths (bundle root):

- `docs/programme/TEAM_LIBRARY_PILOT_MIGRATION_REVIEW_PLAN_2026-12-16.md` (this plan)
- `MIGRATION_COMPATIBILITY_CONTEXT.json`
- `database/migrations/20261208000001_team_library_pilot.sql`
- `database/migrations/20261208000001_team_library_pilot_rollback.rollback`
- `database/migrations/20261205000001_team_library_wu1.sql` (the applied base)
- `lib/teamLibrary/retrieve.ts` (reader scope: founder vs team askers)
- `lib/teamLibrary/collections.ts`
- `lib/teamLibrary/turnRetrieval.ts`
- `scripts/run-sql-migrations.sh`

Old reader paths (under `old-reader/<old reader SHA>/`):

- `app/api/admin/team-library/route.ts` — the old route that writes `team_library_sources`
  and `team_library_events`
- `lib/teamLibrary/store.ts` — the old event writer, for every `action` value it emits

## Independent review questions

1. Is the migration additive with respect to data? Does it drop or rewrite any existing
   row or column? (It alters existing tables by adding columns and constraints, and
   replaces one CHECK constraint.)
2. Will it apply on production PostgreSQL 16 (FK types to `members(id)` uuid,
   `IF NOT EXISTS` idempotency, constraint creation on existing tables, the transaction and
   lock timeout)?
3. Old-reader compatibility in the migrate→swap window: does every `action` the old reader
   writes to `team_library_events` remain allowed by the replaced CHECK constraint? Can any
   old-reader write to `team_library_sources` fail because of the new columns, CHECK
   constraints or the write-once trigger?
4. Member deletion: the new foreign keys to `members(id)` use `NO ACTION`, as WU-1 does.
   Which member deletions would they block (e.g. a team member named as a contributor)? Is
   that a regression against the account-closure path, or consistent with WU-1's
   attribution design?
5. Failure prefixes: if the migration fails part-way, what state can production be left
   in, and is the old reader compatible with it?
6. Is a rollback needed for a code rollback? (The plan's position: no — the new tables and
   columns are unused by the old reader, and the widened action list is a superset.)
7. Reader scope: does `lib/teamLibrary/retrieve.ts` give team-role askers only collections
   with `reader_scope = 'team'` (and `maia_readable`), with `'founder'` as the default for
   every existing and new collection, and can only the founder change the scope?

APPROVED, REVISE and BLOCKED are all lawful verdicts.
