# JARVIS-SOVEREIGN-ACTION-SUBSTRATE-01 — MCP SUBSTRATE CENSUS

**Date:** 2026-09-13
**Class:** Read-only census. No code change, no wiring, no deploy, no lane opened.
**Occasion:** Founder proposal (2026-09-13) to open a bounded Jarvis action lane, resting on the premise *"we already have an MCP foundation."*
**Verification vocabulary:** inherits `JARVIS-COLLABORATION-ARCHITECTURE-CENSUS-01_2026-09-05.md` §2 — `present · partial · absent · unverified · deliberately refused`; realization and verification held as separate axes.

---

## 1. The premise, tested

> *"We do not need to invent Jarvis's tool layer from zero. We need to census, reconcile and constitutionalize the existing MCP substrate."*

**Sustained — and the substrate is larger than the proposal stated.** The proposal named `mcp-servers/{ain,beads,ganglion}` (servers Soullab *exposes*). It did not name `lib/mcp/**` — a 20-file **client** layer that *consumes* external MCP servers. That layer is the load-bearing find, because it is the one with a wire into MAIA.

## 2. What exists

| Component | LOC / shape | State | Evidence |
|---|---|---|---|
| `mcp-servers/ain` | 1,081 LOC · 5 tools (`ain_awareness`, `ain_field_state`, `ain_guidance`, `ain_insight`, `ain_query`) · 2 resources | **present**, unregistered | source read; no `.mcp.json` in repo |
| `mcp-servers/beads` | 490 LOC, single `index.ts` | **present**, unregistered | source read |
| `mcp-servers/ganglion` | 529 LOC Python | **present**, unregistered | source read |
| `lib/mcp/` client layer | 20 files: `MCPClientManager`, `MCPClientService`, `MCPEventBridge`, 6 adapters, 6 `*ConsciousnessIntegration` classes | **present** | `find lib/mcp -type f` |
| **Registration with any agent runtime** | — | **absent** | no `.mcp.json`; searched, not found |
| **Consent gate on MCP member data** | — | **absent** | zero matches for `consent\|sanctuary` in `MCPConsciousnessIntegration.ts` |
| **Refusal-registry entry for MCP** | — | **absent** | 31 entries enumerated; none covers MCP |

**Last touched:** one commit (`66da58b4`). The substrate is not under active maintenance.

## 3. 🔴 THE FINDING — MCP ALREADY HAS A WIRE INTO MAIA COGNITION

`lib/consciousness/maiaOrchestrator.ts:440–465` calls `getMCPConsciousnessIntegration().generateOracleEnrichment(userId, message)` on **every turn through that orchestrator**, and assigns the result to `mcpContext` / `mcpEnrichment` on the context object (`:530–536`) — biometric correlation, schedule timing, task workload, "consciousness markers."

This is **not** a proposed capability. It is checked-in code on a path imported by `app/api/between/chat/route.ts`, `app/api/voice/stream-conversation/route.ts`, `lib/sovereign/maiaService.ts`, `lib/sovereign/maiaVoice.ts` and `lib/maia/canonical-turn/producerRegistry.ts`.

### Why it is nevertheless not reaching members today

Three independent reasons — **only one of which is intentional**:

1. ⛔ **`mcpContext` has ZERO consumers.** `grep -rn "mcpContext" lib app` outside the orchestrator returns nothing. It is produced and never read. *This is the decisive fact and it is load-bearing in the de-escalating direction.*
2. **The transports cannot resolve in production.** Four adapters shell to `npx -y @anthropic-ai/mcp-server-apple-health` and similar — macOS-oriented packages, in a Linux container. Connection fails; the call is wrapped in `try/catch` (`:464`) and degrades silently to `layersFailed.push('mcp-context')`.
3. **Nothing registered the servers.** No `.mcp.json`.

### ⛔ What is NOT true

**It is not gated off.** Four integrations default **ON**: `MCP_APPLE_HEALTH_ENABLED !== 'false'`, `MCP_CALENDAR_ENABLED !== 'false'`, `MCP_OBSIDIAN_ENABLED !== 'false'`, `MCP_BEADS_ENABLED !== 'false'` (`lib/mcp/config.ts:96–120`). No `MCP_*` variable appears in `.env.example`, so an unconfigured environment evaluates these to `true`. The substrate is **declared-on, connection-inert, output-unconsumed** — safe by accident on two counts and by omission on the third.

**Production state is `unverified`.** This census did not read production env or logs. It asserts the source tree only.

### Consequence for the proposed lane

The founder's containment clause — *"explicitly scoped so it cannot alter MAIA cognition"* — **cannot be established by declaration.** A wire already exists. Scope becomes structurally true only if the lane's first act addresses it. That is a founder fork, recorded in §5, not decided here.

## 4. Salvage adjudication (proposal §2, sustained with one addition)

- **transport / tool protocol / audit infrastructure — SALVAGE.**
- **old psychological authority — DO NOT SALVAGE.** Confirmed by name: `awareness-detect.ts`, `knowledge-gate.ts`, `evolution-guidance.ts` (`ain_guidance`), `collective-insight.ts`. These assert developmental state *about a member* and must be adjudicated against Invariant 16 (Constitutional Direction of Authority) and `refusal-16-developmental-state-shaping-guard.ts` before any re-registration.
- ⭐ **ADDITION — `lib/mcp/integrations/*ConsciousnessIntegration.ts` inherits the same suspicion.** These name themselves as consciousness inference over calendar, health and task data. The proposal's salvage list did not cover them because it did not know they existed.

## 5. Founder ruling (2026-09-13) and re-landing (2026-12-16)

⭐ **Q1 RULED: QUARANTINE FIRST**, with the law **sharpened** — the census had framed the refusal around MCP; the ruling refused that as too narrow:

> **No externally acquired member-specific context may be acquired for, attached to, or admitted into MAIA cognition without an explicit authorized acquisition/admission path.**

⭐ **TWO BOUNDARIES, HELD SEPARATE:** **ACQUISITION** — may Soullab obtain this information *for this turn*? · **ADMISSION** — may it *participate in MAIA cognition*? *Connecting Apple Health is not consent to read it on every conversational turn.* Collapsing them lets a technical connector stand in for an admission authority.

⛔ **The zero-consumer finding was refused as a defence.** Founder: *"Dormancy is not sovereignty. A path nobody currently consumes is still a path."* The census's own de-escalating fact establishes only that the path is **dormant downstream, not absent upstream**; one added read would have activated a member-data ingress **with no architectural decision required**. `currently nobody reads it` is contingent; `cannot enter` is a boundary.

⭐ **Mirror finding:** the inward twin of the outward custody boundary. Information crossing **outward** needs custody; member-specific information crossing **inward** needs **admission authority**.

### 🔴 The ruling reverted, by maintenance rather than by decision

⛔ **The September repair never merged.** The repository was **transferred and its history rewritten** (`SoullabTech/Sovereign` → `Soullab/Sovereign`; the then-base `e1c6f527b` is **not an ancestor** of the December tip). The remediation branch was orphaned and could not merge. ⚠️ **This census landed; the ruling, the quarantine and the refusal did not** — so for three months the production record said Q1 was open, which was true, while the fix that closed it sat unreachable. *A ruling that can be undone by repository maintenance was recorded but not enforced.*

### Re-landed 2026-12-16

Re-verified against live history **before** re-applying — nothing had changed: call site **byte-identical**, `mcpContext` still **zero readers**, `MCPConsciousnessIntegration.ts` still **zero consent references**, `config.ts` still **four default-on integrations**.

1. **Crossing cut.** `lib/consciousness/maiaOrchestrator.ts` — acquisition block, `mcpContext` / `mcpEnrichment` admission assignments, and the `@/lib/mcp/integrations` import removed; quarantine comment at the site records the ruling and its reversion.
2. **Law named.** `tests/constitutional/refusal-registry/refusal-33-external-member-context-admission.ts`, registered. ⚠️ **Renumbered 32 → 33**: `refusal-32` was taken by `no-covert-developmental-steering` while this repair sat unmerged.

### Evidence

- **Registry: `113 passed · 0 failed · 0 warned` (25 refusals).** R33 PASS.
- ⭐ **R33 falsified in all three assertions independently**, each reverted: substrate re-import → RED · `generateOracleEnrichment(` → RED · `mcpContext:` → RED · clean → GREEN. The September proof was **not** carried over — a file re-edited is a detector unproven.
- `npm run check:no-supabase` — clean.
- ⚠️ **`npm run typecheck` is RED, and was RED before this change** — `tsconfig.ship.json` TS5101 / TS5107 (TypeScript-7 deprecations), reproducing identically on the stashed clean tree, in **September and again in December**. Not caused here, not repaired here; an unowned toolchain finding now three months old.
- **Delta owned by this change: `COVERAGE LOST (7)`** — the five `lib/mcp/adapters/*` and two `lib/mcp/integrations/*` files left the `tsconfig.ship.json` program while remaining on disk. ⭐ **Intended, and itself evidence the crossing is severed**: cognition no longer reaches `lib/mcp` by any import edge. ⛔ **NOT re-baselined** — a governed act, and not performable here without also absorbing the two unrelated diagnostics.

### Bounded — deliberately NOT done

⛔ MCP not redesigned · ⛔ no consent UX · ⛔ `lib/mcp/**` untouched and undeleted (quarantine is not deletion) · ⛔ adapters NOT folded into the action lane · ⛔ no server registered · ⛔ no acquisition/admission path designed · ⛔ production unread.

## 5b. Still open (not decided here)

- **Q1 — Containment.** ⭐ **RULED and re-landed; see §5.** Does the lane's first act **quarantine** the `maiaOrchestrator:440–465` enrichment call (making the "cannot alter MAIA cognition" scope structurally true), or leave it untouched as inert legacy (scope true only by accident)?
- **Q2 — Default-on posture.** Do the four `!== 'false'` defaults get inverted to explicit opt-in as a standalone hygiene act, independent of the lane?
- **Q3 — Refusal coverage.** Should "no MCP-sourced member data reaches MAIA cognition without a named consent gate" become refusal-32, before any adapter work?

## 6. Standing

**LANE NOT OPENED · CROSSING QUARANTINED (re-landed 2026-12-16) · R33 FALSIFIED · NO SERVER REGISTERED · NO ADAPTER BUILT · NO ACQUISITION/ADMISSION PATH DESIGNED · NO DEPLOY · PRODUCTION UNREAD.**

⛔ **Not deployed.** The quarantine is on a branch; production still runs whatever is live. *Merged is not deployed, and this is not yet merged.*

Classification is deliberately conservative: nothing here is called a violation whose semantics were never constituted. An unconsumed variable is not a disclosure; a default-on flag with no working transport is not an active channel. **But neither is a defence — it is an absence of consequence, not an absence of authority.**

> *The tool layer does not need to be invented. It needs to be found, bounded, and told what it may not do.*
