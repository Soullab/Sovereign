---
room: Now What? Arrival
human_activity: arriving at the Now What? door — through an invitation link to a shared field, or returning — and entering the room as one's own signed-in Soullab account
surfaces:
  - app/now-what/arrive/**
change_class: experiential
principles:
  - Now What? arrival ordering invariant (Kelly ruling 2026-07-29) — no account-creating field before eligibility is established; existing members always have a sign-in path
  - One door into an account (identity integrity direction, 2026-12-07) — an account is created only through the emailed-code sign-up, which proves the person owns the address; this door no longer collects name, email or password to create one
  - "Your key is yours" — privacy and choice stated before entry, as facts
reference_surfaces:
  - docs/design/contracts/studio-doorway-join.md
  - docs/design/contracts/colab-invite-acceptance.md
shared_with_house: the Now What? field mark and warm dark field · amber hairline actions · quiet single-column layout · one Soullab identity and the emailed-code sign-in
distinct_to_room: the room's own voice ("You were invited here.", "the room knows whose field to hold"); no Soullab navigation
screenshot_desktop: docs/design/contracts/screenshots/now-what-arrival-desktop.png
screenshot_mobile: docs/design/contracts/screenshots/now-what-arrival-mobile.png
experience_verification: Walked live 2026-12-08 on a local dev server (port 3124, this branch) against a throwaway database holding only fictional people, at 1280x800 and 375x812. Without an invitation (/now-what/arrive) — "Welcome back." with sign-in only; no account fields. With an invitation (next=/now-what/room?fieldContext=now-what) — "You were invited here.", the privacy sentence, "Create my key" / "I already have a key" and one button "Create my key and enter"; no input fields. Signed out, pressing it returned 401 and sent the person to /signin?method=code with this exact arrival page as the return path; the sign-in page shows "Sign in with an emailed code." Signed in as a fictional member, pressing it returned 200 and opened /now-what/room?fieldContext=now-what; the member count did not change (no second account).
---

# Now What? Arrival — Experience Contract

## What this room is for

Someone has been invited into a shared Now What? field, or is coming back to one. This is the threshold. It should
say what the place is and that what they say there is theirs, and then let them in as themselves — never as a new,
unproven account made on this page.

## Arrival

> **You were invited here.** — or, without an invitation, **Welcome back.**

Where am I: the Now What? door. What is it for: entering the room that holds the work started together. Where can I
begin: one button; the sign-in or sign-up happens on the shared emailed-code page and returns here.

## Gestures

| Gesture | Language used | Why this wording |
|---|---|---|
| Invited, signed out | "Create my key and enter" → emailed-code sign-in → back here | The account is made where email ownership is proven; the invitation is kept in the return path |
| Invited, signed in | "Create my key and enter" → the room | The member's existing account is used; no second key is made |
| Already have a key | "I already have a key" → "Sign in and enter" | Existing members always have a sign-in path |
| No invitation | "Welcome back. Sign in to continue. If someone invited you to a new field, open the link they sent — it carries what this door needs to set up a key." | States why there is no create path here without the link |

## Changes made for identity integrity (2026-12-07)

The create path used to ask for name, email and password on this page and create an account from them, which let an
unproven email become an account. It now collects nothing; without a session the person signs in or signs up with an
emailed code and returns. The old "You already have a key for this email" pivot is gone with it, so this page no longer
says whether an address has an account.

## Known, not changed here

- "Create my key" still reads as account creation for a person who already has a Soullab account and is signed in;
  for them it enters with their existing key. Left as is (copy within the room's voice), noted for the next copy pass.
