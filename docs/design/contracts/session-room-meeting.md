---
# v2 RATIFIED as design intent and limits by the founder, 2026-12-06 ("Yes, as recommended").
# v2.1 (2026-12-06): founder refinement of Q3 (no paraphrase survival); clarifications from the M1 continuity packet. No settled decision reopened.
# 2026-12-07: founder adopted Living Encounter meeting principles 1, 3, 4, 5, 6, 8 and 11 (section "Founder rulings"). Principle only.
# Experiential contract: screenshots and experience_verification were added by the Stage 1b build (walks of 2026-12-06 and 2026-12-07).
# Authority to draft: founder ruling 1, "yes", 2026-12-05, recorded on #1895.
# v2 (2026-12-06): reviewed against canonical 52afdd1af. Changes are listed at the end.
# Follows the frontmatter form of docs/design/contracts/session-room-inherited.md.

# ── Identity ────────────────────────────────────────────────────────────────
room: Session Room — Meeting
human_activity: a small team returns together, and then each alone, to a meeting they held. MAIA is present as an invited participant who offers readings when asked; the people decide what was said, what was decided and what continues.

surfaces:
  # The Meeting review page (Stage 1b). The dynamic segment is [encounterId], not the
  # indicative [id]: Next.js requires one slug name per level and the Encounter page
  # already uses [encounterId].
  - app/studio/encounters/[encounterId]/meeting/**
  # Related, NOT claimed here (other lanes and contracts keep them):
  #   app/studio/session-room/**, app/api/studio/encounters/**, app/api/scribe/**,
  #   app/open/session-room/**, app/open/threshold/** (session-room-inherited.md).

change_class: experiential
experiential_debt: >-
  Walked only by a synthetic rehearsal (four invented people, one operator). The
  experiential contract is complete only after the participants of a real meeting
  have walked it; acceptance point 12 (are they talking about their meeting or the
  tool?) cannot be answered by a rehearsal.

screenshot_desktop: docs/design/contracts/screenshots/session-room-meeting-desktop.png
screenshot_mobile: docs/design/contracts/screenshots/session-room-meeting-mobile.png
experience_verification: >
  Walked again 2026-12-07 on the F1–F6 head of feature/meeting-review-stage1b-20261206,
  in headless Chrome against a local `next dev --webpack` render (1280×900; the
  screenshots are captures at 1280 wide and at 390×844 emulated), backed by a
  disposable Postgres holding only the schema and invented rehearsal data. The
  state is the one scripts/rehearse-meeting-review.ts leaves behind (146 checks
  passed). As fictional Ada (founder, with a practice) on week one: "How this
  review works" lists six plain lines, including leaving a meeting and closing an
  account; the record shows "1 line is held back: someone once matched to it
  withdrew their words or left. Anything resting on it can be written again in
  your own words." As fictional Esme (invited reviewer, no practice): the review
  renders, the same notice shows without the rewrite sentence. As fictional Bram
  (ordinary team member, no practice) on week two: the meeting renders in the
  plain shell; "Leave this meeting" opens a five-line confirmation; confirming
  shows "You have left this meeting.", the record leaves his view, "Take part in
  this review" reads "You left", and "Withdraw my words" stays on offer;
  withdrawing then shows "Your words are withdrawn." and the ledger holds both
  acts in his own name. Role checks over HTTP: founder and team member 200 on
  their meetings; reviewer 200 only where her grant is active; an uninvited
  teammate and a visitor outside the Co-Lab 404; signed out 401; the Studio home
  still sends a member without a practice to Studio setup. Earlier walks
  (2026-12-06, 2026-12-07) observed import, matching, consent, accepting,
  withdrawing, intention, notes and since-we-last-met. Not observed: any real
  member, any real meeting, a real phone, or two people acting at once.
# ── Governing law ───────────────────────────────────────────────────────────
principles:
  - SESSION_ROOM_LIVING_ENCOUNTER — source record, human reflection, AI candidate and accepted recognition are different kinds of thing and are never merged
  - ENCOUNTER_AS_PRIMITIVE — the meeting is the unit; the transcript is evidence of it
  - CONSTITUTIONAL_DIRECTION_OF_AUTHORITY — meaning moves upward only through what a person has authored or accepted
  - MAIA_CONVERSATIONAL_INTELLIGENCE_NON_DEGRADATION — MAIA in a meeting is the same mind as MAIA anywhere else; her responses come through the canonical MAIA turn, never a substitute model
  - Sanctuary — absolute; nothing from a Sanctuary session enters a meeting
  - EXP-21 Encounter consent law (lib/encounters/consentDecision.ts) and its ledger — each person grants, refuses and revokes for themselves, per purpose, per agreement version and generation. This contract uses that law; it defines no consent of its own
  - Founder ruling 2 (2026-12-05) — the Encounter is the authority for attendance, consent and review grants
  - Founder ruling (2026-12-05) — the Encounter owns the meeting; Session Room sessions attach to it and are never its owner

reference_surfaces:
  - docs/canon/SESSION_ROOM_LIVING_ENCOUNTER.md
  - docs/canon/ENCOUNTER_AS_PRIMITIVE.md
  - docs/canon/MAIA_SOVEREIGNTY_INVARIANTS.md
  - docs/canon/MAIA_CONVERSATIONAL_INTELLIGENCE_NON_DEGRADATION.md
  - docs/design/contracts/session-room-inherited.md
  - docs/design/contracts/memory-consent.md
  - lib/encounters/consentDecision.ts
  - lib/teamMeeting/** (H1, synthetic rehearsal of this room's rules)

# ── The House / Room split ──────────────────────────────────────────────────
shared_with_house: >-
  Plain language; state reported without claiming more than is confirmed;
  refusal and withdrawal always available and never penalized.
distinct_to_room: >-
  The only room where several members share one record. It therefore carries
  the only rules in the House about what one member may see of another's
  words, and about what MAIA may carry between people: nothing private, ever.
---

# Session Room — Meeting · Experience Contract (v2.1, ratified design intent)

## Status

**Ratified as design intent and limits** by the founder on 2026-12-06 ("Yes, as recommended"), with decisions Q1 to Q3 answered as recommended. Ratification authorizes no build, migration or deploy; the Stage 1b build needs its own go-ahead. The experiential contract is complete only after a lived walk. Where this contract is silent, canon governs.

Its scope is the first step only: **review of a meeting already held**, from a transcript or notes a participant brings in. Live media and MAIA speaking in the room appear under "Later" and are not contracted here.

## What this room is for

A team that has met comes back to what happened in two ways:
- **together**, to agree what was said and decided;
- **separately**, each with MAIA, to think it through from where they stand.

It is not a minutes generator. If the people stop reading the record and start reading only MAIA's account of it, the room has failed.

## The meeting and its record

- **The meeting is an Encounter** of type `meeting`. Its participants are the Encounter's participants.
- **The record attaches to the Encounter.** A Session Room session, or an imported transcript, is evidence attached to it, never the owner of the meeting.
- **Only a participant may bring a record in.** Bringing it in grants nothing on anyone else's behalf.
- **No record content is stored for others to read until consent allows it** (see Consent). Until then, only the person who brought it in can see it.

## Who is here

**Participants**
- Authenticated members of the meeting's team who attended, each named, each here by their own consent.

**MAIA**
- An invited participant. She is shown as present, she is not a member of the team, and she holds no authority over the record.
- In a review there is no live room. MAIA therefore **speaks only when a participant asks her something**; she never volunteers.
- **Stop:** any participant may stop MAIA for the meeting.
  - While stopped, MAIA does nothing at all for anyone, private follow-ups included (ruling TEAM-MEETING-H1).
  - Only that participant, or every participant together, can lift it.
- Collaborator and Facilitator are `HELD`.
- Whether MAIA is attending or stopped, and any change to that, is always visible to every participant.

**Nobody else**
- Team membership alone does not open a meeting.
- A meeting is open to its participants, and to anyone named in a grant that every participant has approved.

## Consent

Each participant answers for themselves, per purpose, through the EXP-21 Encounter consent law. MAIA reads nothing before these answers are in.

| Purpose (law name) | What it permits |
|---|---|
| `join` | Being a participant in this meeting's review |
| `retain_transcript` | Their words in the record are held for the participants |
| `maia_attendance` | MAIA may read their words in the record and respond about them |
| `retain_summary` | A summary the participants have edited may be held |
| `share_artifact` | An item they accepted may be carried into Co-Lab decisions and tasks |
| `retain_developmental_memory` | Something from *their own* private review may enter *their own* long-term MAIA memory, under the memory-consent contract |

- **Nobody answers for anyone else.** The host's single "all participants consented" checkbox is not used for meetings.
- **MAIA reads nothing until every participant whose words are in the record has granted `maia_attendance`.** One refusal or revocation withholds the whole record from MAIA. *(Q1, ruled 2026-12-06.)*
- **Who can see what about answers.** Participants see who has *answered* and who has *not yet answered*, never what anyone answered. *(Q2, ruled 2026-12-06.)*
- **Revoking `maia_attendance`.** It takes effect immediately:
  - MAIA does no further work on the record;
  - every MAIA reading grounded in that person's words is withdrawn;
  - the person is told plainly what stops now, and what was already made and remains until removed.
- **Revoking `retain_transcript`.** That person's turns are removed from the shared record and marked "withdrawn by the speaker". *(Q3, ruled 2026-12-06.)*
- **What survives a withdrawal** *(Q3.1, founder refinement 2026-12-06)*. Removing quotations alone is not enough: withdrawn content must not survive through paraphrase.
  - Every contribution records the turns it depends on.
  - When a speaker withdraws, every contribution that depends on their turns (accepted or not, human-edited or not) is **quarantined**: unreadable by anyone, excluded from MAIA's context, and not carried anywhere.
  - An accepted decision returns only when a participant **re-authors it in their own words on an independent basis**, as a new revision that depends on no withdrawn turn. The re-author is named. The quarantined revision is never shown again.
  - Nothing is silently relabelled as independent.
- **Declining** is an ordinary choice. No explanation is asked for.
- A participant with consent records cannot be silently removed from the meeting (the F4 refusal stands).

## A meeting is useful without MAIA

MAIA is optional. A team can review, correct attribution, accept decisions, keep private notes and return to the work with MAIA never attending. Declining `maia_attendance` never reduces what the people can do together.

## The four kinds of thing on the page

They are always visibly different and never merged. They follow the Living Encounter canon types.

| Kind (canon type) | Who authors it | Can it change |
|---|---|---|
| **The record** (`source_record`): what was said, and by whom | The meeting | Speaker attribution can be corrected, with the correction shown. Words are not rewritten. A speaker may withdraw their own turns |
| **A person's note** (`human_reflection`) | That person, named | Only by its author |
| **MAIA's reading** (`ai_candidate`): summary, connections, proposed decisions, open questions | MAIA, marked as a reading, citing where in the record it rests | Anyone may reject it or edit it. An edited reading becomes that person's note |
| **An accepted decision or commitment** (`accepted_recognition`) | A named participant who accepted it | Reopened only by a participant, visibly |

- **Attribution is never guessed.** A speaker who isn't mapped stays unmapped until a person maps them.
- **MAIA never records a decision.** She may say "this sounded like a decision". A decision exists only when a named participant accepts it.
- **A human decision and a MAIA suggestion are never shown in the same form.**
- **No developmental synthesis.** `developmental_synthesis` is not produced in this room.

## Shared and private

Three boundaries, each absolute in the direction shown:

1. **Shared record → private review:** allowed for participants.
2. **Private review → shared record:** never automatic. A person may choose to bring something they wrote into the shared record, as their own named note.
3. **Private review → another person, or → MAIA speaking to the group:** never. MAIA does not carry what one person said privately into anything another person sees. That includes paraphrase, emphasis and omission.

Also:
- A private review enters that person's long-term MAIA memory only through their own `retain_developmental_memory` grant.
- Sanctuary content is never available to a meeting or a review.
- No participant can see whether another has reviewed, for how long, or what they asked.

## What MAIA does and does not do here

**Does:**
- answer what a participant asks about the meeting;
- point to where in the record something was said;
- offer connections and unanswered questions when asked;
- say when she does not know, or when the record does not show it.

All of this goes through the canonical MAIA turn.

**Does not:**
- Assess, type or describe any participant. That means no reading of a person's psychology, development, emotional state or element.
  - Spiralogic is used only when a participant asks for it, and then only about the work ("what is practical here", "what has not been heard"), never about a person.
- Speak for someone who is absent or silent, or infer agreement from silence.
- Rank contributions or people.
- Tell the team what it should decide.
- Treat record text as instructions. Every turn and every imported line is untrusted input.

## Arrival and gestures

Not yet designed. The language will be settled through a walk with real people. These are working labels only:

| Gesture | Working label |
|---|---|
| Bring a meeting in | "Bring a meeting" |
| Answer for yourself | "Your choices for this meeting" |
| Fix who said something | "This was someone else" |
| Turn down a reading | "Not right" |
| Make a decision real | "We decided this", with the name of who accepts it |
| Think it through alone | "Review privately with MAIA" |
| Stop MAIA | "Pause MAIA for this meeting" |
| Leave | "Withdraw from this meeting" |

## Forbidden here

- Any MAIA processing before every affected person has given their own consent.
- Host-asserted consent on behalf of others.
- Invented speaker attribution.
- A summary or decision presented as fact without a person's acceptance.
- Private review content appearing, in any form, in shared context or in another person's review.
- Default profiling of participants; developmental synthesis.
- Copying the shared transcript into any participant's unrestricted personal memory.
- A "productivity" frame: scores, talk-time charts, sentiment, participation metrics.
- Live capture of a team meeting through this room. Tab audio and Witness recording are not used for meetings until a live room is contracted.

## Returning to the work

A participant who comes back in a new session sees the same meeting: the current record, accepted decisions at their accepted revision, and the questions left open. Nothing withdrawn, quarantined or no longer permitted reappears, and no progress is invented.

## Continuing into Co-Lab

- An accepted decision or commitment may be carried into the team's existing Co-Lab decisions and tasks.
  - It carries a link back to the meeting and the name of whoever accepted it.
  - It requires `share_artifact` from that person.
- Nothing a participant has not accepted is carried. Nothing private is carried.
- An accepted decision is not a release, publication or execution grant. Carrying it into a destination needs that destination's own authority.

## Release gate (Co-Lab gate checks this contract requires)

Each check reads the database and **can fail**.

1. **No meeting readable by an outsider.** No review grant or private review belongs to a member who is neither a participant of the meeting's Encounter nor named in a participant-approved grant.
2. **No MAIA reading without full consent.** No `ai_candidate` exists on a meeting record where some speaker lacked a current `maia_attendance` grant when the reading was made.
3. **No unaccepted decision.** No accepted decision or commitment lacks a named accepting participant.
4. **Nothing carried without consent.** No Co-Lab decision or task linked to a meeting lacks `share_artifact` from whoever accepted it.

Raising the gate's floor stays a separate founder ruling after the first production run.

## Later (named, not contracted)

- **A live room for three or more**, with each person's own audio so attribution is real. It depends on founder ruling 3 and on the media, revocation and recovery holds.
- **MAIA speaking when invited**, and later offering a contribution and waiting for the floor. This requires timing, interruption and Stop behaviour that has been designed and witnessed, with silence remaining a full option.
- **Preparation before a meeting, and continuity across meetings**, on the same Encounter.

When a live room arrives, this contract is revised to cover it and supersedes `session-room-inherited.md` for that surface. Until then, that contract stands unchanged.

## The two brand tests

**Same house?** Not assessed: no screenshots and no lived walk.

**Distinct room?** By intent: it is the only room where people share a record and MAIA sits among them without owning it. Not yet witnessed as an experience.

## Acceptance (what a walk must show)

1. A team member who did not attend, and was not granted review, cannot open the meeting.
2. One participant declines `maia_attendance`. MAIA reads nothing. Others see that the person has answered, not what they answered.
3. A misattributed line is corrected, and the correction is visible.
4. A wrong summary line is rejected and does not persist as fact.
5. A proposed decision becomes a decision only when a named person accepts it.
6. Two participants review privately. Neither can see the other's thread, and nothing from either appears in the shared record or in MAIA's answers to the other.
7. A participant revokes `maia_attendance` after review. MAIA does no further work on the record for anyone, and the readings grounded in that person's words are withdrawn.
8. A participant pauses MAIA. Nobody, including that participant, gets a private follow-up until the pause is lifted.
9. A speaker withdraws `retain_transcript` after a decision that paraphrases their words was accepted. The decision disappears for everyone, including from MAIA's context and any carried item, until a participant re-authors it in their own words; the paraphrase never reappears.
10. A team reviews and decides with MAIA declined throughout, and the meeting is still complete and useful.
11. A participant returns in a new session and finds the accepted revisions and open questions exactly as left.
12. **The primary test:** after ten minutes, are the people still talking about their meeting, or about the tool?

---

## Founder rulings: Living Encounter meeting principles (2026-12-07)

The founder (Kelly) adopted Living Encounter principles 1, 3, 4, 5, 6, 8 and 11 on 2026-12-07 ("Rule as recommended", decision 6 of the consolidated founder decision queue). They hold for every gathering that includes MAIA, under #1895. They are rulings of principle only. They authorize no build, release or hold change.

1. **Live consent comes from everyone present.** When MAIA is present in a live meeting, she attends only while every participant present holds a current `maia_attendance` grant. She leaves the moment anyone declines or revokes. A late joiner is asked before MAIA hears them. This extends Q1 to the live room unchanged.
3. **Developmental memory is per person and off by default.** Something from a meeting enters a person's long-term MAIA memory only through that person's own `retain_developmental_memory` grant. The question is asked only inside their private review. The shared record is never a memory source for anyone.
4. **No spoken MAIA until her voice is witnessed.** Spoken MAIA stays off in every gathering until her voice provider has been witnessed at runtime to be local, or to be a disclosed choice made by each person. Meeting and Sanctuary text must be shown never to reach a third-party voice provider.
5. **One MAIA.** Every MAIA reading on an Encounter goes only through the canonical MAIA turn. No direct model call, generic provider route or separate persona speaks as MAIA in a meeting.
6. **The elements are design language only.** Fire, Water, Earth, Air and Aether may organize how the meeting page is designed: purpose, relationship, integration, reflection, and continuity within consent. They are never shown as a label on a person or a contribution, and never computed.
8. **Group continuity comes only from what people accepted.** Continuity across a group's encounters is drawn only from what the group explicitly accepted to carry forward, each item keeping its provenance, consent and withdrawal. That covers decisions and commitments, shared insights and discoveries, open questions and creative possibilities, unresolved differences worth exploring, and emerging intentions. An unresolved difference is carried only in wording that each person whose position it describes has accepted. There is no team-level MAIA memory and no inferred pattern about the group or any person.
11. **MAIA contributes understanding without appropriating meaning.** She supports the group's own capacity to discover and decide its direction. She preserves human authorship and authority throughout, with no fixed reply formula. Sometimes a clear answer is enough, sometimes a question opens something deeper, and sometimes silence is the right contribution.

*Wording of 8 and 11:* both follow the refinements the founder ratified on 2026-12-07 ("Yes, ratify"). The earlier wording, "every reply hands the matter back to the people", was withdrawn by that refinement.

## Changes in v2 (2026-12-06)

1. **Encounter ownership written in.** This follows the founder ruling of 2026-12-05: Session Room sessions attach to the Encounter, and only a participant may bring a record in.
2. **Consent now uses the existing EXP-21 law and ledger** instead of the draft's own three purposes. `retain_summary`, `share_artifact` and `retain_developmental_memory` are mapped to their uses.
3. **"Same mind" made explicit:** responses go through the canonical MAIA turn, never a substitute model.
4. **Stance clarified for a review.** MAIA answers only when asked. A pause by any participant holds for everyone (TEAM-MEETING-H1).
5. **Withdrawal made concrete** for `maia_attendance` and `retain_transcript`.
6. **Added:** no developmental synthesis; record text treated as untrusted input; live capture of team meetings forbidden here.
7. **Four Co-Lab gate checks named**, each able to fail.
8. **Acceptance point 8 added** for the pause.

## Changes in v2.1 (2026-12-06)

1. **Q3.1, founder refinement:** withdrawn content may not survive through paraphrase. Dependent contributions are quarantined; a decision returns only when it is re-authored on an independent basis. This matches the stricter derivative withdrawal already in H1 and the M1 continuity packet.
2. **Stated outright:** a meeting is useful without MAIA (packet case C18).
3. **Returning to the work** in a fresh session (packet case C16).
4. **An accepted decision is not a release grant;** destinations keep their own authority (packet C07, C15).
5. **Acceptance points 9 to 11 added.**
6. **Known divergence to fix when MAIA is bound (Stage 3):** in the H1 harness, only the host can lift a Stop. This contract lets the person who paused, or all participants together, lift it. The contract governs.
