# JARVIS / Ganesha executive support — claim verification

**Date:** 2026-12-16
**Class:** Read-only verification of an outward-facing draft. No code change, no lane opened, no claim ratified.
**Occasion:** A draft describing JARVIS as "where Soullab is putting Ganesha's approach to executive support into practice", intended to be carried "back into the Instinct AI conversation" — i.e. outward. `docs/canon/MARKETING_CLAIM_DISCIPLINE.md` governs every outward claim by its own terms, so it governs this one.
**Instruments applied:** Live / Designed / Vision · Center of Gravity · Failure Test.
**Evidence base:** `origin/clean-main-no-secrets` @ `bcbb0c8fc`, read by `git show` / `git grep` / `git ls-tree`. GitHub API was unreachable this session (see §5), so no issue comment or pull request cited in the draft was read.

---

## 1. What verified cleanly

| Draft claim | State | Evidence |
|---|---|---|
| Focus Garden: name the obstacle, three gates, one small step, decide whether to keep it | **Live (code) · locally verified** | `components/ganesha/FocusGarden.tsx`; `app/api/focus/garden/route.ts`; contract `docs/design/contracts/focus-garden.md` |
| Keeping is an explicit, default-off member act; Field placement is a second, separate act | **Live** | Contract `forbidden here`: storing without explicit "Keep this"; placing in Field without explicit "Add to my Field". Walk: unticked → 0 rows; ticked → 1 kept pattern |
| JARVIS Desktop is real, with voice capture and a local voice | **Live** | `jarvis-desktop/src/` — `main.js:721` hold-to-talk on-device whisper; `talk/kokoro-speaker.js`; `continuity.js` read-only recall bridge |
| Co-Lab / Personal Field layering as the frame for shared vs private | **Live as architecture (Accepted ADR)** | `docs/adr/010-personal-professional-portal-layers.md`, Accepted 2026-07-01 |
| Team Library exists | **Live (admin surface)** | `lib/teamLibrary/*` (10 modules); migration `20261205000001_team_library_wu1.sql` |
| Member-facing executive assistance is still at the design stage | **Accurate** | No member-facing surface found |

⭐ The draft's two load-bearing qualifiers — *"candidate"* and *"still at the design stage"* — are doing honest work. The corrections below are narrower than the draft's overall posture.

## 2. 🔴 Corrections required before this goes out

### 2.1 ⛔ "George distinguishes thinking aloud from forming an intention, making a commitment, or reaching a decision."

**George is a text-to-speech voice.** `jarvis-desktop/src/talk/kokoro-speaker.js:2` — *"George's voice: local Kokoro TTS (Kokoro-FastAPI, voice `bm_george`)"*; `talk-renderer.js:38` — *"George is speaking. Press Stop (or Esc) to cut him off."*

The sentence attributes a semantic distinction to speech synthesis. That is not a wording slip in this codebase: the Deep-Intelligence Gate (`docs/canon/MAIA_CONVERSATIONAL_INTELLIGENCE_NON_DEGRADATION.md`) exists to hold exactly this line — *STT/TTS are sensory infrastructure; the mind may not be substituted.* Crediting a voice with a cognitive act is that confusion run backwards, published.

**Repair:** name the actual subject (JARVIS, or the commitments candidate). The distinction itself was **not located** in the tree: `thinking aloud` appears only in `data/ain/source/The-Modern-Enneagram-Kacie-Berghoef.txt`, `docs/press/KELLY_WRITING_CONSTITUTION.md` and `maia_notes/08_spiralogic_patterns.md` — never in commitments code or contract, on the tip or on `chore/commitments-design-docs{,-revised}`. ⚠️ **Unverified, not absent** — it may live in the unmerged candidate this session could not read.

### 2.2 ⚠️ "Commitments" now denotes three different objects

| Use | What it is | State |
|---|---|---|
| `components/practitioner/dashboard/CommitmentCards.tsx` → `app/practitioner/dashboard/page.tsx` | counts over `rl_containers` (practitioner relational containers) | **Live** |
| House Commitments member room | `docs/architecture/COMMITMENTS_SCHEMA_AND_LINK_CONTRACT.md` | ⛔ Its own header: *"Status: PROPOSAL… Class: Designed, not Live… **Commitments does not exist**"*, at **Candidate**, blocked on PR #793 |
| The "installed commitments candidate" the draft describes | JARVIS Desktop | **Unverified here** |

The repo already ruled on this collision (contract §1a, 2026-07-29: *"the namespace is therefore load-bearing"*). An outward sentence saying "the installed commitments candidate" without naming which object invites the reader to hear the member room — the one the repo says does not exist.

### 2.3 ⚠️ "Read-only morning briefs and meeting prep are in review"

**No `morning brief` or `meeting prep` file exists on any of the ~400 remote branches** (`git ls-tree` swept per branch). Separately, JARVIS Desktop already has a thing called a **brief** — and it is something else: a work brief carrying *objective · scope · will-not · done-when · who-does-it*, with an "Open in Claude Code" action (`talk-renderer.js:60-67`). `app/api/practitioner/clients/[clientId]/prep/route.ts` is practitioner client prep, not teammate meeting prep.

⚠️ **Classified `unverified`, not `absent`.** "In review" means an open pull request, and PR #2643 was unreadable this session; a fork branch would not appear in this sweep. But the claim cannot presently be attributed, and the word "brief" is already spent in the same product.

## 3. ⭐ The transcript gate is open in a stronger sense than the draft states

The draft says: *"we need to verify that history retrieval, summaries, memory extraction, and later model calls all honor those permissions, including after access is withdrawn. The evidence you shared leaves that acceptance gate open."*

**The gate is not open pending verification. The path does not exist yet.** `TEAM_LIBRARY_AUDIENCE` (`lib/teamLibrary/audience.ts`) is admin roles plus `TEAM_LIBRARY_READERS`, and nothing outside the admin surface reads Team Library — `git grep` over `lib/` and `app/` returns only the library itself and `lib/marketing/teamOrientation.ts`. There is no chat consumer, no retrieval path, and therefore no propagation behaviour that evidence could confirm or refute. No permission-propagation guard exists; `access.?(withdraw|revok)` matches two unrelated files.

**Why the distinction matters for the sentence itself:** "verify that X honors permissions" tells a reader X exists. The honest form is that the boundary is a **design obligation before build**, not a verification task on shipped behaviour. That is a stronger position for Soullab, not a weaker one — it is the difference between *we must check our mechanism* and *the mechanism must be built to carry permissions from the start*.

## 4. 🔴 Regression found while verifying — unrelated to the draft, reported because it was found

**The MCP member-context crossing quarantined by founder ruling on 2026-09-13 is live on the production branch.**

- `lib/consciousness/maiaOrchestrator.ts:446` — `mcpEnrichment = await mcpIntegration.generateOracleEnrichment(userId, message);`
- `:532` — `mcpContext: mcpEnrichment?.contextBlock || undefined,`

Cause is mechanical, not anyone's lapse: the repository was **transferred and its history rewritten** (`SoullabTech/Sovereign` → `Soullab/Sovereign`; the old base `e1c6f527b` is **not an ancestor** of today's tip). The remediation branch was left on an orphaned lineage and could not merge. The **census** doc reached the tip; the **ruling, the quarantine and the refusal did not**.

⭐ **The production record is therefore honest about production**: the landed census still records Q1 as open, which is true today. Nothing misstates itself. What is missing is the fix.

⛔ Also: `refusal-32` on the tip is now `refusal-32-no-covert-developmental-steering.ts` — a different refusal. The September file would collide on number and needs renumbering before it can land.

⚠️ This is the **same missing boundary as §3**, in a second instance: external member-specific context reaching cognition with no admission authority. One hole, two doors.

## 5. What this verification could not establish

⛔ **No GitHub API access this session.** Every `repos/{owner}/{repo}/…` call for `SoullabTech/Sovereign` redirected to a numeric-ID path the proxy refuses — the signature of a renamed or transferred repository. `Soullab/Sovereign` is not enabled for this session, and `add_repo` refused it: a repository named `sovereign` is already attached and this environment checks out at `<cwd>/<name>`, so the two cannot share a session.

Therefore **unread, and cited by the draft**: issue #1913 comments `7621832204` · `7623211754` · `7776377317`; issue #1896 comment `7440141577`; PR #2643. Their claims are neither confirmed nor refuted here.

⛔ The draft's links are to `github.com/Soullab/Sovereign/…` and are **correct**; this session's git remote (`SoullabTech`) is the stale name.

⛔ The attached `Pasted text(893).txt` was not available — this session's container was replaced and non-repository files did not carry over.

## 6. Center of Gravity

The draft's centre is the closing question: *can each teammate put work down, trust they can find their place again, and share only what the team needs?* Against the tree, the three clauses do not sit at the same maturity:

| Clause | Where it actually stands |
|---|---|
| **put work down** | Live for the founder on Desktop; Live as a practitioner room in Focus Garden |
| **find their place again** | Live for the founder (`continuity.js`, read-only recall) |
| **share only what the team needs** | ⛔ **Not built.** §3 — no path carries a permission from Team Library into a conversation, and none withdraws it |

**Failure Test:** if a reader believed this draft entirely and a teammate then asked *"what stops a quote I lost access to from showing up in tomorrow's summary?"* — the honest answer today is *nothing is built that would, and nothing is built that could.* A draft that reads as though the mechanism exists and merely awaits verification would have mis-set that expectation. The first two clauses can be claimed today, each scoped to who actually has it. The third is Designed at best.

## 7. Standing

**NOTHING RATIFIED · NO CLAIM STATE MOVED · NO CODE CHANGED · NO LANE OPENED · FIVE CITED GITHUB ARTIFACTS UNREAD · PRODUCTION DATABASE UNREAD.**

Per `docs/canon/CLAIM_STATE_AUTHORITY.md`: evidence licenses, it does not itself edit the public record. This document licenses nothing; it reports what the tree says, and names precisely where it could not look.

> *We do not tell tomorrow's story as if it were today's — and we do not tell today's story about a mechanism that is not yet built.*
