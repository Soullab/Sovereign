---
room: MAIA
human_activity: arriving into a conversation with MAIA and knowing, before the first word, that MAIA is an AI companion and not a person
surfaces:
  - components/maia/MaiaArrivalField.tsx
change_class: experiential
principles:
  - HONEST-AI-01 — founder ruling 2026-11-29 "Yes, honest AI": MAIA keeps her name, voice and character and never claims or implies being human
  - CT Public Act 26-15 § 5(b) — a conspicuous AI notice, using the static option (visible throughout the interaction)
  - SOULLAB_THEME — the notice is quiet, small and beneath the composer; it informs without becoming a banner, modal or warning
reference_surfaces:
  - components/OracleConversation.tsx (text composer notice, data-testid="maia-ai-disclosure", the approved form this repeats)
  - docs/design/contracts/maia-room.md
shared_with_house: one notice text for every MAIA surface (lib/maia/aiNotice.ts), same size and tone as the text composer's notice
distinct_to_room: on Arrival the notice sits directly under Arrival's own composer, because Arrival hides the conversation's composer and its notice while it owns the viewport
screenshot_desktop: docs/design/contracts/screenshots/honest-ai-arrival-notice-desktop-crop.png
screenshot_mobile: docs/design/contracts/screenshots/honest-ai-arrival-notice-mobile.jpg
experience_verification: "2026-11-29, local only. Uncommitted presentation fixture (app/dev/maia-ai-notice-review, deleted after capture) rendered MaiaArrivalField and OracleConversation with FICTIONAL props (name Robin); dev server on honestai.localhost:3792, no .env.local, no database, no member data. Arrival at 390x844 (full screenshot) and 1440x960: notice present, visibility visible, full opacity once the field's fade-in completed, readable beneath the composer. The desktop Arrival fade-in stalled inside the browser pane's scaled emulation, so the desktop evidence is a crop taken after the fade completed. Voice mode (OracleConversation, initialShowChatInterface=false) at 1440x960 and 390x844 after Tap to Enable Audio: the voice-mode notice (data-testid=maia-ai-disclosure-voice) renders under the Text control, above the voice bar, without overlap; the text composer notice is absent there, which is the gap this closes. Voice-mode evidence: screenshots/honest-ai-voice-notice-desktop.jpg and honest-ai-voice-notice-mobile.jpg. Not witnessed on a real device or a deployed build."
---

# MAIA Arrival — AI notice (HONEST-AI-01)

## What this adds

One quiet line beneath Arrival's composer:

> MAIA is an AI companion, not a person. Not a substitute for professional care. In crisis, call or text 988.

The same text appears under the text composer and, in voice mode, under the Text control. All three read from `lib/maia/aiNotice.ts`.

## Why here

The conversation's notice lives in its text composer. Arrival hides that composer while it owns the viewport, and voice mode removes it from the page. Without this line a member could arrive and speak to MAIA without ever seeing the notice.

## Forbidden here

- Making the notice dismissible, collapsible or conditional.
- Turning it into a banner, modal or alert. It is information, not alarm.
