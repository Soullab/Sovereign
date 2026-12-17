---
room: Co-Lab Notifications
human_activity: a Co-Lab member choosing whether Soullab emails them when someone messages or mentions them.

surfaces:
  - app/team/(shell)/notifications/**
  - components/team/NotificationSettings.tsx

change_class: structural
structural_rationale: the 2026-12-16 change (founder "Yes, build email notices") lists email switches only for the notices Soullab actually sends, direct messages and @mentions, and says plainly what the email contains. Before it, the screen showed switches for emails that were never sent. The layout, switch control and styling are unchanged.

principles:
  - MAIA_SOVEREIGNTY_INVARIANTS — each member decides whether Soullab emails them; the email says who and where, never what was written
  - MARKETING_CLAIM_DISCIPLINE — the screen offers only what runs today, never a switch for an email that is not sent

reference_surfaces:
  - docs/design/contracts/co-lab-direct-messages.md
  - docs/design/contracts/house-continuity-thresholds.md

shared_with_house: the Co-Lab shell and its sidebar.
distinct_to_room: a member's own notice choices; nothing here is visible to anyone else.
---

# Co-Lab Notifications

The member's own switches for Soullab's email notices. Today there are two: a direct message, and an @mention in a channel. The in-app unread count is always on. The email names who wrote and where, with a link back; the message itself stays in Co-Lab.
