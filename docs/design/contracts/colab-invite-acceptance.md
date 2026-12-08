---
room: Co-Lab Invite Acceptance
human_activity: opening an invitation someone sent to join their Co-Lab, signing in (or creating the one Soullab account) with the address it was sent to, accepting it, and arriving in that Co-Lab
surfaces:
  - app/team/invite/**
  - components/team/InviteAcceptClient.tsx
change_class: experiential
principles:
  - One door into an account (identity integrity direction, 2026-12-07) — an invite link never creates an account; new people use the normal emailed-code sign-up, then return to the invite
  - Explicit acceptance (founder ruling 2026-12-07) — nobody joins a Co-Lab without pressing Accept, signed in as the address the invitation was sent to
  - "No invisible commons" (lib/team/colabTeams.ts) — membership is explicit; no member is routed into someone else's workspace without an invitation they accepted
  - MARKETING_CLAIM_DISCIPLINE — copy states facts only
reference_surfaces:
  - docs/design/contracts/studio-doorway-join.md
  - docs/design/contracts/now-what-arrival.md
shared_with_house: Soullab mark · the House's dark field and amber primary action · one Soullab identity · the emailed-code sign-in used everywhere else
distinct_to_room: the inviter's name and their own words lead; the page asks for nothing except the one action that fits the person's state (sign in, or accept)
screenshot_desktop: docs/design/contracts/screenshots/colab-invite-acceptance-desktop.png
screenshot_mobile: docs/design/contracts/screenshots/colab-invite-acceptance-mobile.png
experience_verification: Walked live 2026-12-07/08 on a local dev server (port 3124, this branch) against a throwaway database holding only fictional people (Rowan Example inviting kit@example.invalid to "Example Co-Lab"; Sam Other as a second account), at 1280x800 and 375x812. Signed out — the page shows "Sign in to accept" and "New to Soullab? Create account"; both lead to /signin?method=code with the invite as the return path, and the sign-in page shows "Sign in with an emailed code." Signed in as Sam — Accept was refused by the server (403) with "This invitation was sent to a different email address. Sign in with that address to accept it."; the invite stayed open and no membership was written. Signed in as Kit — Accept showed "Welcome to Soullab · Taking you to the Co-lab…" and opened the Co-Lab; the database held exactly one new row (Kit, member, Example Co-Lab) and the invite was marked accepted by Kit. Before the fix below, Kit was instead taken to a newly created empty "Kit Example's Co-Lab". Both phone and desktop walks were repeated after the fix from a clean state.
---

# Co-Lab Invite Acceptance — Experience Contract

## What this room is for

Someone in a Co-Lab has invited a person by email. This page is what that person meets when they open the link. It
should say plainly who invited them and to what, and then offer only the one step that fits: sign in, or accept.

## Arrival

> **You've been invited — Rowan Example has invited you to join a Soullab Co-lab.**

Where am I: an invitation. Who sent it: the inviter, with their own message. What do I do: sign in (or create my
account) with the address it was sent to, then accept.

## Gestures

| Gesture | Language used | Why this wording |
|---|---|---|
| Signed out | "Sign in to accept" · "New to Soullab? Create account" | Both lead to the one emailed-code door; the link itself never creates an account |
| Signed in, accept | "Accept & join workspace" | Joining is an act the person takes, never automatic |
| Signed in as another address | "This invitation was sent to a different email address. Sign in with that address to accept it." | States the fact and the next step; reveals nothing about any other account |
| Accepted | "Welcome to Soullab · Taking you to the Co-lab…" | Then opens the Co-Lab they just joined |
| Server error | "Could not add you to the Co-Lab — your invite is still valid, please try again" | True: the invite is only marked accepted after membership is written |

## Changes made in this walk (2026-12-07)

- **Arrive in the Co-Lab you joined.** After accepting, the page now opens the Co-Lab from the accept response (the
  same `colab_team_id` setting the Co-Lab switcher uses). Before, a person with no Co-Lab of their own was taken to a
  newly created empty one instead of the one they had just joined.
- **Wrong-account wording.** The refusal now carries a code (`INVITE_EMAIL_MISMATCH`) and the page adds the next step
  ("Sign in with that address to accept it.").

## Known, not changed here (noted, not redesigned)

- The page shows the full invited address ("Invite sent to …") to anyone holding the link. This is how it already
  works on main; the link is the secret. Whether to mask it is a presentation question for the invitations owner.
- The page's own signed-in display reads the plain `maia_member_id` cookie before the session. It decides only which
  buttons to show; accepting is decided server-side from the verified session (`getMemberIdFromRequest`), which
  rejects a mismatched claim. Recorded for the security owner, not changed here.
- Automatic invitation email stays on HOLD (#2620); this page works with copied links.
