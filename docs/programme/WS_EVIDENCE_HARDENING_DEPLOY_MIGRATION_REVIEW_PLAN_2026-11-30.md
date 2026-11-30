# Writer's Studio evidence-hardening deploy 2026-11-30: review plan for its one migration

**Date:** 2026-11-30
**Status:** BOUNDED INDEPENDENT REVIEW PLAN. This plan gives no deployment authority by itself.

**Founder authorization:** Kelly, in session on 2026-11-30.
- After #2491 merged, the founder was asked "Put this on the live website now?" and answered **"Yes, deploy it"**.
- That covers an independent review of this migration and, if the review is admitted, a full deploy of canonical with this migration.
- An admitted review licenses one migrate-before-swap sequence, for the exact pending set below and no other.

**Live old reader:** `a04d7e86873b6bb7ddf46c8150030f80ac696b0e` (`a04d7e868`).
- Production has run it since 2026-11-29 23:28Z, as image `sha256:a6e34eccfb0431b99188eeb9d3e3f3e7f806c7ec924b2683d42d7053e4e64f9a`.
- The rollback image `maia-sovereign:previous` is `sha256:940607d43cbcc37935a60509a442e9607467f6fb47238a046092745a1f08e08d`.
- The harness also supplies the old reader through the bundle's `MIGRATION_COMPATIBILITY_CONTEXT.json`.
- The deploy lane re-witnesses it immediately before mutation.

## Release candidate scope

The target is the canonical commit that merges the PR carrying this plan. It must differ from `b623515792ec3f8e6323d4cc03380fb36c16d711` (`b62351579`, the #2491 merge) by this one Markdown file only.

First-parent merges on canonical since the old reader, observed by the harness through `git log`:

| PR | What it touches | Application code? | Migration? |
|---|---|---|---|
| #2475 | Adults-only attestation: `lib/auth/adultStanding.ts`, `app/api/members/attest-age/route.ts`, `app/api/members/register/route.ts`, `app/api/between/chat/route.ts`, `app/api/sovereign/app/maia/route.ts`, `app/api/sovereign/app/maia/list/route.ts`, `components/OracleConversation.tsx`, `components/safety/AdultConfirmationGate.tsx`, `config/accessMatrix.ts`, `lib/http/apiBase.ts`, tests | yes | no |
| #2476 | Crisis harm-to-others: `lib/safety/crisisAssessment.ts`, `lib/sovereign/maiaService.ts`, `app/api/sovereign/app/maia/list/route.ts`, crisis corpus and matrix, voice crisis test | yes | no |
| #2485 | J3-4 refusal CI: `.github/workflows/canonical-pr-quality.yml` only | no | no |
| #2491 | Writer's Studio release-evidence hardening: `lib/writersStudio/releaseEvidence.ts`, `app/api/admin/writers-studio/evidence/route.ts`, `app/admin/writers-studio/page.tsx`, tests, **this migration** and its rollback | yes | **yes** |

**What this review covers, and what it does not:**
- It covers the migration act only.
- It is not a code review of #2475, #2476 or #2485. Those merged on canonical under their own lanes.
- The reviewer may note anything in them that interacts with this migration. None of them reads or writes the three `writer_studio_*` evidence tables.

## Exact production-pending set

The production ledger (`schema_migrations`) was read on 2026-11-30 at about 14:50Z. Every other `.sql` file in the target's `database/migrations/` is recorded. One migration is pending:

1. `database/migrations/20261130000001_writer_studio_evidence_hardening.sql`
   sha256 `d56718e0d467660c2eeb48a63565dfeb309d945c5542ea01750e3a7be7cdec9b`

Its rollback is `database/rollbacks/20261130000001_writer_studio_evidence_hardening_ROLLBACK.sql`. That is outside `database/migrations/`, and `scripts/run-sql-migrations.sh` selects only `/app/database/migrations/*.sql`. The reviewer should confirm both.

## What the migration does

It opens `BEGIN`, then `SET LOCAL lock_timeout = '5s'`, then:

1. **`writer_studio_releases` columns and constraints.**
   - Adds nullable `source_sha TEXT` and `image_id TEXT` (`ADD COLUMN IF NOT EXISTS`).
   - Adds three CHECK constraints, each permitting NULL:
     - `source_sha` is 40 lowercase hex;
     - `image_id` is `sha256:` plus 64 hex;
     - `candidate_sha` is a prefix of `source_sha`.
2. **Foreign keys.** Drops and re-adds the two foreign keys `writer_studio_release_evidence_release_key_fkey` and `writer_studio_metric_snapshots_release_key_fkey`, changing `ON DELETE CASCADE` to `ON DELETE RESTRICT`.
3. **Transitions table.** Creates `writer_studio_release_transitions` (`id uuid DEFAULT gen_random_uuid()`, `release_key` FK RESTRICT, `from_status`, `to_status`, `requirements jsonb`, `actor`, `at`) and an index.
4. **Triggers.**
   - Creates `writer_studio_refuse_mutation()`, plus BEFORE UPDATE OR DELETE row triggers on evidence, metric snapshots and transitions.
   - Adds a BEFORE DELETE row trigger on releases.
5. **Identity guard.** Creates `writer_studio_release_identity_guard()` and a BEFORE UPDATE row trigger on releases. The trigger refuses any change to:
   - `release_key`, `candidate_sha`, `canonical_parent_sha`, `created_at`, `created_by`;
   - a non-NULL `source_sha`;
   - a non-NULL `image_id`.
   `status` and the narrative columns stay updatable.
6. **Table comments.**

It drops no column, rewrites no data and backfills nothing. Constraint and trigger statements are guarded by `IF EXISTS` / `IF NOT EXISTS`, and the functions are created with `CREATE OR REPLACE`, so a re-run is safe.

## Production facts supplied to the reviewer

These were read-only, counts and schema only, taken 2026-11-30 at about 14:50Z. They contain no member content.

- **Database:** PostgreSQL 16.13. `gen_random_uuid()` is available.
- **Row counts:** `writer_studio_releases`, `writer_studio_release_evidence` and `writer_studio_metric_snapshots` hold **0 / 0 / 0 rows**.
- **Constraints on those tables** (the full set):
  - releases: `writer_studio_releases_pkey`, `writer_studio_releases_status_check`;
  - evidence: `writer_studio_release_evidence_pkey`, `…_gate_id_check`, `…_status_check`, and `writer_studio_release_evidence_release_key_fkey` = `FOREIGN KEY (release_key) REFERENCES writer_studio_releases(release_key) ON DELETE CASCADE`;
  - metric snapshots: `writer_studio_metric_snapshots_pkey`, `…_status_check`, and `writer_studio_metric_snapshots_release_key_fkey`, identical apart from its table.
  The foreign-key names the migration drops are therefore the names production holds.
- **Not yet present:**
  - no user triggers on the three tables;
  - no function named `writer_studio_refuse_mutation` or `writer_studio_release_identity_guard`;
  - `writer_studio_release_transitions` is absent.
- **Ledger:** the newest applied migration is `20261127000001_pro_studio_grants.sql`. `20261130000001` is not recorded.

## Deployment ordering (as implemented in `scripts/deploy-production.sh`)

1. Exact target materialization.
2. Build and pre-swap image provenance.
3. Admitted migration review, compatibility and all-prefix compatibility.
4. Exact pending-set re-witness.
5. Exact old-reader re-witness.
6. The migration runs, **while the old reader is live**.
7. Rollback tags and candidate swap.
8. Running provenance, health and smoke tests.

A failed migration must leave the candidate unswapped and the old reader live.

## Independent review questions

1. **Additive.** Establish that the migration drops, rewrites or backfills no existing data.
   - Given 0 rows, do the new CHECKs and foreign keys validate trivially?
   - Is any DDL here a full-table rewrite?
2. **Lock-timeout law.** Is `lock_timeout` set inside the transaction before any DDL? Judge the lock risk on three small admin-only tables, which only the old route below reads and writes.
3. **Constraint names.** Given the production facts, does `DROP CONSTRAINT IF EXISTS` remove the existing CASCADE foreign keys, so that exactly one foreign key per table remains, with RESTRICT? If a name differed, the old CASCADE foreign key would silently survive beside the new one. Say whether the facts exclude that.
4. **Old reader against the final schema.** The only old-reader code that touches these tables is `app/api/admin/writers-studio/evidence/route.ts` at the old reader (confirm by search).
   - Do its `INSERT` statements name their columns, so the new nullable columns are simply NULL?
   - Does any old `UPDATE` (`advance_release`) change a column the identity guard refuses?
   - Does any old path `DELETE` from these tables, or `SELECT *` and depend on the column set?
5. **Prefix compatibility.** There is one migration and one transaction, so prefix 1 is the whole set. Establish that it is compatible with the exact old reader still being live.
6. **Target reader against the final schema.** Do the target route's statements match the final schema? Check:
   - the release column list;
   - `INSERT … source_sha, image_id`;
   - `UPDATE … image_id … WHERE image_id IS NULL`;
   - the `SELECT … FOR UPDATE` and `UPDATE status` inside one transaction;
   - `INSERT INTO writer_studio_release_transitions`.
   Would any target write be refused by the new triggers or CHECKs on the paths the route itself takes?
7. **Content boundary.** Does anything in the migration or the target route add a place for manuscript, prompt or MAIA-response content? The tables must stay structural.
8. **Rollback.** Rollback is `scripts/deploy-production.sh rollback` to the previous image, with the schema left in place.
   - Judge what the old reader does with the hardened schema; this is the same as Q4.
   - Judge whether the manual rollback script is safe. It should refuse while any transition row exists or any release carries `source_sha`/`image_id`, and otherwise restore the CASCADE foreign keys and drop the additions.
9. **Gaps.** Name anything the triggers do not cover that a reviewer would expect them to, for example `TRUNCATE`. Say whether it matters for this deploy.

A verdict of `REVISE` or `BLOCKED` is lawful and must never be converted into approval.

## Minimum physical Reads

- this plan;
- `MIGRATION_COMPATIBILITY_CONTEXT.json`;
- `database/migrations/20261130000001_writer_studio_evidence_hardening.sql`;
- `database/rollbacks/20261130000001_writer_studio_evidence_hardening_ROLLBACK.sql`;
- `database/migrations/20260930000001_writer_studio_release_evidence.sql`;
- `scripts/deploy-production.sh`;
- `scripts/run-sql-migrations.sh`;
- target `app/api/admin/writers-studio/evidence/route.ts`;
- target `lib/writersStudio/releaseEvidence.ts`;
- target `app/admin/writers-studio/page.tsx`;
- exact old-reader `app/api/admin/writers-studio/evidence/route.ts`;
- exact old-reader `app/admin/writers-studio/page.tsx`.

Old-reader paths live beneath `old-reader/<exact-old-reader-SHA>/...` in the bundle. Search may help find files but does not count as coverage.

## Required review JSON

The review carries the ordinary Review-Custody fields: `verdict`, `plan_sha256`, `trace_id` (the reviewer session id), `reviewer`, `summary`, `findings`, `coverage.files` and `limitations`.

It also carries `migration_compatibility`:
- `instrument = migration-compatibility/v1`;
- `verdict` COMPATIBLE or INCOMPATIBLE;
- the exact full old-reader and target commits;
- `pending` = the one path with its SHA-256;
- `old_reader_evidence` = the old-reader files read, each with repo path, SHA-256 and trace path;
- `rationale` and `limitations`;
- `failure_prefix_compatibility`, with `instrument = migration-prefix-compatibility/v1`. Its verdict may be `ALL_PREFIXES_COMPATIBLE` only if the prefix is established. It holds exactly **one** prefix entry, bound to the migration's path and SHA-256, with `through_path`, `through_sha256`, `rationale` and `limitations`.

## Existing evidence may inform, not substitute

- **#2491:** 33 new or changed Jest tests pass, and there are no TypeScript regressions. CI was 11/11 green.
- **Throwaway PostgreSQL 16 cluster:** 26/26 checks pass, with a server-up guard. On it:
  - every refused mutation was witnessed;
  - `image_id` bound once;
  - the rollback refused while evidence existed;
  - on an empty ledger, apply → rollback → apply was clean, with the foreign keys back to CASCADE and then RESTRICT.
- **Approval:** the founder approved #2491 on their own authority, with no Mentor approval (recorded on the PR). No independent Class A/R20 review of #2475, #2476 or #2485 is claimed here.

This review covers the migration act only.

## Closing condition

An admitted `APPROVED` review with `COMPATIBLE` and `ALL_PREFIXES_COMPATIBLE` licenses the migrate-before-swap sequence above, for this exact pending set and no other. It is not a statement that the migration or the feature is correct.
