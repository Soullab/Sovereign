---
room: Studio — Scheduled email
human_activity: A practitioner writing an email to a client and choosing when it goes out, knowing Soullab sends exactly what they wrote and nothing more.
surfaces:
  - app/studio/scheduled-sends/page.tsx
change_class: experiential
principles:
  - MAIA_SOVEREIGNTY_INVARIANTS — the practitioner authors every word; the page states plainly when Soullab will not send
  - CONSTITUTIONAL_DIRECTION_OF_AUTHORITY — approval is Soullab's act, shown as a plain fact, never as a nudge to the client
  - MARKETING_CLAIM_DISCIPLINE — the page never says an email was sent when it was only scheduled or held
reference_surfaces:
  - docs/design/contracts/soul-portrait-generate.md
  - docs/design/contracts/pro-studio-introduction.md
shared_with_house: the Studio's dark instrument field, amber for notices that need the practitioner's attention, one plain sentence per state
distinct_to_room: the only Studio room where something leaves Soullab on a timer, so the approval state is stated above the composer before anything is written, not after a send fails
screenshot_desktop: docs/design/contracts/screenshots/studio-scheduled-sends-awaiting-approval-desktop.jpg
screenshot_mobile: docs/design/contracts/screenshots/studio-scheduled-sends-awaiting-approval-mobile.jpg
experience_verification: 2026-12-05 local walk on walk.localhost:3021 (branch feature/practitioner-mail-via-soullab-20261205, local dev database, in-memory mail provider so nothing left the machine), signed in through the dev-only login as the seeded Demo Practitioner with no mail approval. The amber line "Your email sending is awaiting Soullab approval. Anything you schedule will wait and go out once you are approved." sits under the page introduction before the composer. "Send a test to myself" answered "Your email sending is awaiting Soullab approval." instead of the former "Test failed: unknown error". Desktop captured at 1280 wide and phone at 375 wide. On the phone the existing "Send at" date field runs past the card's right edge; that predates this change and is not altered here. Not the founder's own experiential acceptance.
---

# Studio — Scheduled email — Experience Contract

## What this room is for

Writing an email to a client and choosing when it goes out. The practitioner writes
every word; Soullab sends it from its own address, with replies going to the
practitioner, once Soullab has approved that practitioner's sending.

## Arrival

> **Scheduled email** — "Write an email and choose when it goes out. MAIA sends exactly what you wrote, when it's due — nothing more."

Before approval, one amber line follows: the practitioner knows before writing that
anything scheduled will wait.

## Gestures

| Gesture | Language used | Why this wording |
|---|---|---|
| Schedule | "Schedule send" | names the act, not a promise of delivery |
| Test | "Send a test to myself" | the practitioner sees what a client would receive |
| Not approved yet | "Your email sending is awaiting Soullab approval." | a plain fact, with no blame and no error language |

## Forbidden here

- saying "sent" for mail that was only scheduled or held
- "unknown error" where the real reason is known
- any wording that pressures the practitioner or the client

## The two brand tests

**Same house?** Yes: the Studio field, amber notices and plain sentences used across Studio and Soul Portrait.

**Distinct room?** Yes: it is the one Studio room built around a timed send, and it leads with whether sending is open.
