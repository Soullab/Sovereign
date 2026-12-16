# PT-3 — CUTOVER REHEARSAL WITNESS (disposable infrastructure)

**Date:** 2026-12-16
**Subject commit:** `6cbdce9d9c6b78dbdec35e983db8cd9f9b0ac6f0` (`6cbdce9d9`)
**Authority:** founder instruction, this session — *"Verify 6cbdce9d9"*, then *"Run partial rehearsal"*, then *"Run census leg"*, then *"Write witness record"*.
**Claim state:** `6cbdce9d9` is **VERIFIED IN CODE AND REHEARSED IN SCHEMA · NOT PINNED · NOT DEPLOYED.**
**Production:** UNCHANGED. No production database was read or written. No deploy ran. EXPERIENCES migration remains HOLD; ENCOUNTER remains HELD.

---

## 0. What this record is, and what it is not

This is a **rehearsal** witness, not a production witness. It records the §XI return gate
verified by reading the exact tree of `6cbdce9d9`, plus the subset of that gate which could be
*executed* against disposable infrastructure in an ephemeral cloud container.

It does **not** establish that PT-3 is enforced in production. Per §XII, PT-3 is enforced in code
and not in production, and this record does not move that line. Five return-gate items require
the container topology and were **not** run here; they are named in §6 and remain open.

The founder's standing instruction — *"The Docker/Postgres-dependent witnesses should then be run
against disposable infrastructure before production execution"* — is the authority for §3–§5.
That instruction is **partially discharged**: the Postgres-dependent witnesses ran; the
Docker-dependent ones did not.

---

## 1. Fidelity boundary (read this before trusting anything below)

The rehearsal environment is **not** a production clone. Stated plainly, because the difference
is the whole reason a rehearsal result is weaker than a production result:

| | rehearsal | production |
|---|---|---|
| database | PostgreSQL 16.15 + pgvector, fresh local cluster, UTF8 | `maia-postgres` container |
| schema origin | replay of the migration set from this tree | historical, built over time incl. out-of-band work |
| topology | one process, one pool, unix/loopback | multi-container bridge network |
| process identity | **root** | `soullab` |
| owner role | `soullab` SUPERUSER (as production's migration authority is) | same shape |
| app role | `maia_app` created by the PT-3 migration itself | same |

**The schema is a fixture, not a clone.** See §2.

---

## 2. Pre-existing finding — the migration set does not replay cleanly from scratch

The project's own runner (`scripts/run-sql-migrations.sh`, unmodified, invoked exactly as the
`migrate` compose service invokes it) halted at:

```
→ 20251231_memory_architecture_enhancements.sql
ERROR:  relation "developmental_memories" does not exist
```

A from-scratch replay therefore **cannot** reproduce production's schema from the tree alone:
at least one migration depends on an object created later in sort order or out of band.

To obtain a usable fixture, the remainder was replayed with a rehearsal-only variant that
**skips and records** a failing migration instead of `exit 1`. Result: **462 applied, 15 not
applied.** The unapplied set:

```
20251231_memory_architecture_enhancements.sql
20260112000010_add_origin_route_and_processing_profile.sql
20260204000001_engine_comparisons.sql
20260205000001_labtools_business_ops.sql
20260211212847_member_videos.sql
20260315120000_pattern_ledger.sql
20260629000001_encounters.sql
20260629000002_encounter_type.sql
20260630000001_studio_people_team_scope.sql
20260630000004_sessions_encounters_team_scope.sql
20260630000005_memory_atoms_scope.sql
20260630000006_practitioner_files_team_scope.sql
20260704000001_soul_portrait_subject_person.sql
20260705000001_encounter_streams_and_consent.sql
20260705000002_encounter_stream_lifecycle.sql
```

**None is a PT-3 prerequisite.** Every table the PT-3 migration and the falsifier touch applied
fully. This finding is **pre-existing migration-set drift, not a PT-3 defect**, and is recorded
here because it was discovered here, not because it belongs to this lane.

---

## 3. The PT-3 migration, and the cutover's own step-7 assertions

`20260908000001_pt3_source_custody_enforcement.sql` applied through the real runner, with
`GIT_COMMIT` set to the full 40-character SHA, as `scripts/pt3-cutover.sh` requires.

| cutover step-7 assertion | observed |
|---|---|
| migration attributed to `ACCEPTED_SHA` | `1` — authority `soullab`, commit `6cbdce9d9c6b…0ac6f0` |
| `writer_experience%` tables (§XII) | `0` |
| `maia_app` created, not superuser | `super=false bypassrls=false createdb=false` |
| protected tier ownership untouched | all four tables `owner=soullab` |

---

## 4. The boundary, exercised

### 4.1 The 2026-09-08 falsifier's mutations, as `maia_app`

| attempt | result |
|---|---|
| `UPDATE manuscript_sections SET body=…` | REFUSED — permission denied |
| `DELETE FROM manuscript_source_arrivals` | REFUSED |
| `UPDATE` arrival `source_text` + matching hash | REFUSED |
| `DELETE` / `INSERT` `manuscript_sections` | REFUSED |
| `UPDATE manuscript_source_representations.custody` | REFUSED |
| `SELECT` on the protected tier | permitted (runtime requires it) |

### 4.2 The grants are cut at column granularity — and this is the point

Two direct protected-tier writes exist in live application code
(`lib/manuscript/source/arrivals.ts:94,137`). They were investigated as a candidate
outage-time break. **They are not one.** The grants `maia_app` actually holds:

```
manuscript_sections:                 SELECT
manuscript_source_arrivals:          INSERT, SELECT
manuscript_source_representations:   SELECT
source_lifecycle_acts:               SELECT
column grant:  manuscript_source_arrivals.manuscript_id → UPDATE
```

Proven live, on the same row:

```
insertArrival()  INSERT               → row created
claimArrival()   UPDATE manuscript_id → UPDATE 1
                 UPDATE source_text   → permission denied
```

The application may **record** and **claim** an arrival, and may never **rewrite** one.

### 4.3 The lawful seam works under the constrained role

`source_extract()` called as `maia_app` created a representation, wrote a section that `maia_app`
cannot write directly, and recorded lifecycle acts `arrival,extraction`.

Two SECURITY DEFINER functions are deliberately **not** executable by `maia_app`
(`source_assert_owner`, `source_write_representation`); no application code calls either. They are
internal helpers invoked from inside the granted seam functions, which run as owner.

### 4.4 Defence in depth is real — the trigger refuses the owner

```
soullab UPDATE manuscript_sections.body
→ ERROR: PT-3: content-working mutation of protected Source (manuscript_sections) refused —
  work occurs only in a descendant representation
```

The same for `manuscript_source_arrivals`. This is the stated defect of the pre-PT-3 state —
*a refusal boundary controlled by the authority it constrains* — closed and observed.

---

## 5. Witnesses executed

### 5.1 `scripts/witness/pt3-runtime-pool-witness.ts` (return-gate item: sixth pool / B34)

Invoked per its own documented form, against a database whose name satisfies its disposability
guard. Verbatim verdict:

```
READY — 6 pool site(s) discovered; 2 exercised as modules, 4 source-asserted.
With the owner variable absent, none reaches it.
```

Leg 1 found six sites across `lib, app, apps, components, server`; Leg 2 read each and found
every `DATABASE_URL` read constrained-first; Leg 3 removed `DATABASE_URL` from the process and
observed `current_user=maia_app`.

**Stated limit, from the witness's own output:** `apps/api/src/db/postgres.ts` — the B34 pool — is
`source-asserted, module not booted`. The sixth pool is in the census and verified by source; it
was not exercised as a live module.

### 5.2 `scripts/witness/pt3-stage-migration-authority.sh` (return-gate item: B37 fail-closed)

Run against a disposable project fixture, not the production checkout.

| case | result |
|---|---|
| both credentials present | staged, mode `600` both files, `.env.production` unchanged |
| `POSTGRES_PASSWORD` absent | **ABORT**, exit 1, and **no half-staged `.env.migrate` residue** |
| credential path not gitignored | **ABORT**, exit 1 |
| `.env.production` unreadable | **inconclusive — test invalid** |

The last case did not abort **because the rehearsal ran as root**, which bypasses the `-r` test.
Production deploys run as `soullab`. This is a defect in the test, not in the script, and is
recorded as such rather than as a finding.

### 5.3 `scripts/witness/pt3-source-custody-falsifier.ts` (the CENSUS function named in the migration)

The instrument has no leg selector; all four legs ran, against the disposable fixture, as
`maia_app`. Verbatim verdict:

```
passed 25 · failed 0 · structurally-unenforced 0
```

- **Leg 1 (census)** — independently confirms §4.2: exactly **2 Source write sites**, both
  classified lawful (`recordArtifactArrival / recordSuppliedArrival`; `claimArrival`, *"touches no
  source text, hash, or artifact"*). C2 confirms the census cannot go stale; C3 confirms no write
  is a prohibited content-working mutation.
- **Leg 2 (behavioural)** — the shipped content-working paths function under the constrained
  credential: `saveSection` (`act=saved`), `convertDraftToSections` (`act=converted`, 2 sections),
  `authorStructureFromProposal` (`act=ok`). **B4: the descendant working representation DID
  change, draft version=2 — custody is not paralysis.**
- **Leg 3 / 4 (adversarial)** — every attack refused, including a smuggled Source id
  (`refused:section_not_found`), a second arrival *added not merged*, custody correctly FAILING
  when bytes vanish but the hash remains (`verifyCustody→false:artifact_missing`), recovery when
  they return, and member-directed erasure leaving `arrivals=0 manuscripts=0` — **gone, not
  altered.**

Per the script's own note the exit code answers behavioural compliance only; structural findings
are counted separately, and there were **zero**.

**Leg 2 green under `maia_app` is the single most consequential result in this record.** The
cutover is forward-only after quiescence (`die_quiesced`); a missing grant discovered at step 12
would be discovered *during an outage*. That risk is now retired empirically rather than by
reading.

---

## 6. What this record does NOT establish — five items still open

Each needs the container topology and was not run:

1. **G9 — the credential sweep against real containers.** Whether `maia-caddy` and every other
   surviving owner-secret holder is actually found and recreated.
2. **Compose-label resolution inside `discover()`.** `pt3-recreate-credential-bearing-runtime.sh`
   keeps a container only when `pt3_compose_service` resolves its
   `com.docker.compose.service` label. Both the census leg and the re-discovery leg call the same
   function, so a holder whose label does not resolve would be absent from the census, absent from
   the recreate set, and absent from the post-check — and the witness would print READY.
   *This is an architectural observation, not a demonstrated defect; nothing here shows such a
   container exists.* **The live run should compare `discover()`'s row count against `docker ps`
   minus exemptions, by hand, before trusting a READY.**
3. **Step 0's sha256 host-surface comparison** against a real host checkout.
4. **G10 — live connection observation.** `pg_stat_activity` showing real application connections
   as `maia_app`. (The witness correctly treats zero observed connections as a DEFECT, not as
   compliance.)
5. **The deterministic backfill under real quiescence**, at production row counts.

---

## 7. Residual observation (hygiene, not a blocker)

`apps/api/src/db/postgres.ts` retains a bare fallback naming the **owner** role:
`postgresql://soullab@localhost:5432/maia_consciousness`. It is **unreachable in production** —
there is no `network_mode: host`, so `localhost:5432` inside `maia-api` is not `maia-postgres`;
the fallback cannot connect at all. It is a dead string, not a live owner path. Worth deleting in
a later pass so no future reader treats it as a sanctioned default. The file's own comment already
acknowledges that it names the owner role.

Separately: `maia-api`'s healthcheck is HTTP-only, where the workers' is a `psql SELECT 1`. A live
authentication failure there surfaces at request time, not at container health.

---

## 8. Reproduction

```bash
# disposable cluster (PostgreSQL 16 + pgvector), fresh, UTF8
createdb maia_consciousness_fixture   # owner = the migration authority

# the real runner, from a git-archive snapshot of the accepted commit
DATABASE_URL=… MIGRATION_RUN_ID=… GIT_COMMIT=6cbdce9d9c6b78dbdec35e983db8cd9f9b0ac6f0 \
  sh scripts/run-sql-migrations.sh

MAIA_APP_DATABASE_URL=postgresql://maia_app:…@127.0.0.1:5432/maia_consciousness_fixture \
  PT3_POOL_WITNESS_CONFIRM=1 npx tsx scripts/witness/pt3-runtime-pool-witness.ts

PROJECT_DIR=<disposable fixture dir> sh scripts/witness/pt3-stage-migration-authority.sh

DATABASE_URL=postgresql://maia_app:…@127.0.0.1:5432/maia_consciousness_fixture \
  FILE_STORAGE_PATH=<disposable vault> PT3_FALSIFIER_CONFIRM=1 \
  npx tsx scripts/witness/pt3-source-custody-falsifier.ts
```

The rehearsal container, its cluster and its logs are ephemeral and are **not** preserved; this
record is the only durable artifact.

---

## 9. Standing after this record

- `6cbdce9d9` — **NOT PINNED.** Recommendation: do not pin until the five §6 items run on real
  infrastructure. What the rehearsal bought is that the schema, the grants, the seam and the
  falsifier are no longer unknowns; the remaining risk is confined to the container layer.
- **PRODUCTION UNCHANGED.** No deploy, no production database access, no merge.
- **EXPERIENCES migration HOLD. ENCOUNTER HELD.** §XII unmoved.
- The accepted PT-3 Source implementation was **not** revisited, per founder instruction.
