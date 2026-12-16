---
# ── Identity ────────────────────────────────────────────────────────────────
room: Studio Session Room
human_activity: a practitioner, or a person alone, holding a live session and choosing what may be recorded, whether MAIA may take part, and what may be remembered.

# Studio recorder surface only. The native two-person room and its threshold
# (app/open/session-room/**, app/open/threshold/**) are governed separately by
# session-room-inherited.md under EXP-21. The two surfaces share the name
# "Session Room" but are distinct systems (census 2026-11-27).
surfaces:
  - app/studio/session-room/**

change_class: experiential

# ── Governing law ───────────────────────────────────────────────────────────
principles:
  - SESSION_ROOM_LIVING_ENCOUNTER — the room is not a transcription feature; AI contributions are provisional and human authority over meaning is kept
  - ENCOUNTER_AS_PRIMITIVE — the Encounter, not the microphone, is the primitive. This surface does not yet create an Encounter (open owner question, see below)
  - MARKETING_CLAIM_DISCIPLINE — "we do not tell tomorrow's story as if it were today's"; a control's copy may claim only what the code enforces
  - MAIA_SOVEREIGNTY_INVARIANTS — consent before capture; no stealth memory; Off means off

reference_surfaces:
  - docs/design/contracts/session-room-inherited.md
  - docs/design/contracts/studio-maia.md
  - app/studio/session-room/page.tsx as served before this change (founder screenshot, 2026-11-27)

# ── The House / Room split ──────────────────────────────────────────────────
shared_with_house: Studio shell and sidebar, the dark slate/amber palette, the teal "safe default" treatment for Off and Sealed, and the amber and red inline notice style already used for meeting-audio errors.
distinct_to_room: this is the one Studio room that captures people's voices. Its controls are promises made to the person present, so each visible control must be enforced by the server, and every failure must be stated plainly ("Nothing was captured") rather than hidden.

# ── Evidence ────────────────────────────────────────────────────────────────
screenshot_desktop: docs/design/contracts/screenshots/studio-session-room-desktop.png
screenshot_mobile: docs/design/contracts/screenshots/studio-session-room-mobile.png
experience_verification: >-
  The walk took place on 2026-11-27. Branch fix/session-room-controls-truthful ran on loopback
  (127.0.0.1:3127) against a disposable database, maia_session_room_walk_20261127, which held
  only a fictional practitioner. No provider keys or member data were present, and audio uploads
  were off. The walker signed in, opened /studio/session-room at 1440x1000 and at 375x812, and
  confirmed that the corrected processing-boundary copy renders. They chose Solo, Support Off and
  Sealed, then pressed Start Session. The Browser pane blocks the microphone, so this exercised the
  refusal path. The page then showed the red notice "Microphone access was not available, so
  recording did not start. Nothing was captured." The database showed that consent was recorded
  as confirmed before capture was attempted, and that the audio session stored sessionSupport=false
  and memoryPolicy=sealed. Both sessions were then closed: the audio session was marked complete
  with no analysis queued. NOT witnessed: an actual recording, the recording-phase rail with Ask MAIA
  hidden, an upload-failure banner while recording, a physical device, or production.
---

# Studio Session Room — Experience Contract

## What this room is for

A practitioner, a couple or a solitary person opens this room to hold a session in which speech may be captured. Before anything is captured, the person decides three things: who is present (Solo, Witness, Practitioner), whether MAIA may take part (Session Support), and what may be remembered (Sealed or Learning). The room's first duty is that these choices are real.

## Arrival

> **Session Room — Live session companion**

The person sees where they are: a session setup in Studio. They see what the room is for: capturing and reviewing a session. They see what is here now: past sessions and transcript import. They can begin by choosing a container and pressing Start Session. Session Support and Memory default to the protective choices, Off and Sealed.

## Gestures

| Gesture | Language used | Why this wording |
|---|---|---|
| Begin | "Start Session" | unchanged |
| Processing boundary | "Audio is transcribed on Soullab's own server, not on this device." | Replaces "All transcription runs locally", which was false: audio is uploaded to a self-hosted Whisper server. The new line names the real boundary without overclaiming. |
| Failure | "…so recording did not start. Nothing was captured." / "Audio is not being saved…" | A capture failure must say what did and did not happen. It was previously silent. |
| Support Off during recording | Ask MAIA tab absent | Off means MAIA is not in the room. A disabled tab would still put MAIA in view. |

## Forbidden here

- A visible privacy or participation control that the server does not enforce.
- Copy claiming on-device or local processing while audio leaves the device.
- Silent capture failure: showing "recording" while nothing is saved.
- Session speech in operational logs.
- Starting capture before consent is confirmed by the server.

## The two brand tests

**Same house?** Yes. The layout, palette and Studio shell are unchanged from the reference screenshot. The new notice reuses the existing meeting-audio notice pattern, with red for "did not happen" and amber for advisory.

**Distinct room?** Yes. Studio has no other surface where consent, AI participation and memory are chosen before speech is captured. The room's character is its promises, and this change makes them true.

## Open questions held (not decided by this contract)

- **Owner:** this surface has had no owner record. Recommended: EXP-21, as the capture surface of the Encounter.
- **Sealed and cross-session readers:** whether Sealed sessions must also be excluded from series analysis and case memories needs a product ruling. The current copy at page.tsx:883 still promises "will not be … used in future preparation".
- **Support On disclosure:** with Support On, transcript text is sent to the primary LLM provider through the provider layer. The "On" copy does not say so yet.
