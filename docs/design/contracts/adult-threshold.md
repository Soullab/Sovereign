---
room: Adult Threshold
human_activity: stating, once and in one's own words, that one is an adult before speaking with MAIA, or learning plainly that MAIA is not available on this account
surfaces:
  - components/safety/AdultConfirmationGate.tsx
change_class: experiential
principles:
  - MAIA_OATH — MAIA is honest about what it is; the threshold says plainly "MAIA is an AI companion, not a person"
  - MAIA_SOVEREIGNTY_INVARIANTS — the member's own statement is the act; nothing is inferred, scored or verified behind their back
  - INHABITABLE_ARCHITECTURE — a threshold is a doorway into the existing conversation room, not a new room, form flow or account wizard
  - SOULLAB_THEME — the existing dark House field stays visible behind the threshold; one restrained accent on the single action
reference_surfaces:
  - docs/design/contracts/maia-conversation.md
  - docs/design/contracts/conversation-turn-taking.md
shared_with_house: the dark House field and the MAIA conversation room remain visible behind the threshold; same type scale and restraint as the conversation; one action only; no marketing language
distinct_to_room: the threshold appears once, before the first turn, and then is gone; it never returns for an adult who has confirmed. The closed notice is distinct by having no action at all — it offers the 988 line instead of a way around it
screenshot_desktop: docs/design/contracts/screenshots/adult-confirmation-adult-desktop.png
screenshot_mobile: docs/design/contracts/screenshots/adult-confirmation-adult-mobile.png
experience_verification: "2026-11-29, local only (throwaway Postgres with schema copied, zero rows; dev server at adultgate.localhost:3101; two FICTIONAL members). Adult member with no attestation: signed in, opened /maia/encounter, the threshold appeared over the conversation; POST /api/sovereign/app/maia before confirming returned 403 ADULT_ATTESTATION_REQUIRED; ticked the box, pressed Continue, the threshold disappeared, GET /api/members/attest-age returned adult, and exactly one row (adult, unsupervised, studio_path NULL) was appended to member_age_attestations. Member with a 2012 birth date: the closed notice appeared with no action and the 988 line (screenshots adult-confirmation-minor-desktop/mobile.png). The walk caught a real defect: the first build rendered the threshold inside a z-10 stacking context, so it was in the DOM but invisible behind the arrival greeting; it is now portalled to body and verified visible on desktop and mobile. Not yet witnessed: the native iOS app (capacitor origin through the same-origin mutation guard) and guests."
---

# Adult Threshold — Experience Contract

## What this room is for

This is not a room. It is the doorway into the MAIA conversation, shown once. Soullab is
for adults (founder rulings 2026-11-29; Connecticut Public Act 26-15 § 6). The person
states, in one tick, that they are 18 or older, and then the conversation is simply
there. Someone whose recorded birth date shows under 18 meets a plain notice instead,
with the 988 line, and no way around it. The case-by-case path for minors is closed
until the § 6 safeguards and parental tools exist.

## Arrival

> **Before you talk with MAIA**
> Soullab is for adults 18 and over. MAIA is an AI companion, not a person.

## Gestures

| Gesture | Language used | Why this wording |
|---|---|---|
| Confirm | "I confirm that I am 18 or older." | The person's own statement in the first person: the legal "reason to believe", not a verification claim |
| Proceed | "Continue" | One action, disabled until the box is ticked; no second path |
| Closed | "Soullab is currently for people 18 and over, so MAIA isn't available on this account." | Plain and non-shaming; "currently" because the path is closed for now, not forever |
| Support | "call or text 988 (U.S.), or text HOME to 741741" | A minor who reached this point may need help; the notice never leaves them with nothing |

## Forbidden here

- inferring age from writing, voice, astrology data or behaviour
- a second, softer path around the closed notice
- returning the threshold to an adult who has already confirmed
- any language implying MAIA is a person

## The two brand tests

**Same house?** Yes. The House field and the conversation stay visible behind a single
restrained panel; nothing is added to the room itself.

**Distinct room?** It is deliberately not a room: it is a one-time doorway, gone after
one act.
