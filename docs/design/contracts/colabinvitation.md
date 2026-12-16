---
# ── Identity ────────────────────────────────────────────────────────────────
room: CoLabInvitation
human_activity: receiving a personal invitation from someone to join their Co-Lab, and choosing to accept it as yourself.

# Surfaces this contract governs. Globs, repo-relative. Support * and **.
surfaces:
  - app/team/invite/**
  - components/team/InviteAcceptClient.tsx

change_class: experiential

# ── Governing law ───────────────────────────────────────────────────────────
principles:
  - INHABITABLE_ARCHITECTURE — an invitation is a threshold the person crosses by their own choice, not an account the sender creates for them
  - SOULLAB_THEME — restrained dark field, one primary gesture, accent only on the inviter's name and the primary gesture
  - Founder rulings on Co-Lab invitations — delivery is separate from access; nobody joins a Co-Lab without accepting; an invite link never creates an account

reference_surfaces:
  - docs/design/contracts/house-continuity-thresholds.md
  - components/team/TeamSidebar.tsx

# ── The House / Room split ──────────────────────────────────────────────────
shared_with_house: the Soullab mark, the House's dark field and type, the existing sign-in page as the one door into an account, and the House's plain, human wording.
distinct_to_room: a single personal card — who invited you, their own note in their words, which address the invite is for (masked), and one gesture. It is a doorstep, not a room; nothing here is a workspace.

# ── Evidence ────────────────────────────────────────────────────────────────
screenshot_desktop: docs/design/contracts/screenshots/colab-invitation-desktop.png
screenshot_mobile: docs/design/contracts/screenshots/colab-invitation-mobile.png
experience_verification: >-
  Walked locally by JARVIS (not by a member or the founder) against a throwaway
  database holding only a fictional inviter, a fictional Co-Lab and one
  fictional invite; no real data. Signed-out visitor, desktop and phone width.
  Seen: inviter name, their note, the masked invite address, one primary
  button "Sign in or create your account with k***@example.invalid" and the
  line "We'll email a code to that address, then bring you back here to
  accept". The button leads to the normal sign-in page with the invite as the
  return destination. The old link-only account route answered 410 and
  created no account. Changed after the walk: the sign-in link opens the
  emailed-code step; the address is not carried in the link, so the person
  types it, guided by the masked hint. Not re-walked. Not walked: the signed-in
  matching and different-email states, the email-code sign-up itself, and the
  return to accept.
---

# CoLabInvitation — Experience Contract

## What this room is for

A person has been invited by someone they probably know to work alongside them
in a Co-Lab. This doorstep tells them who invited them and why, in the
inviter's own words, and lets them step in as themselves: they prove the
address is theirs, then accept. Receiving the invitation grants nothing until
they do.

## Arrival

> **You've been invited**

Who invited you, their note, which address this invite is for, and the one
way in.

## Gestures

| Gesture | Language used | Why this wording |
|---|---|---|
| Not signed in | "Sign in or create your account with k***@…" | One door for both cases; names the address so the person knows which account to use |
| Signed in, same address | "Accept & join workspace" | The person's own choice to join |
| Signed in, other address | explanation + "Sign out and continue with k***@…" | Never joins the wrong account to a Co-Lab |

## Forbidden here

- Creating an account from the link alone
- Joining a Co-Lab without an explicit accept
- Showing the full invited address on screen

## The two brand tests

**Same house?** Yes: same mark, field and type as the House thresholds, and the
normal sign-in page is the only door into an account.

**Distinct room?** Yes: a single personal card from a named person, unlike any
workspace or listing.
