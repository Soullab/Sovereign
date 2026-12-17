---
room: Co-Lab Direct Messages
human_activity: two or more Co-Lab members talking privately with each other inside the Co-Lab they share.

surfaces:
  - app/team/(shell)/dm/**
  - components/team/MessageInput.tsx
  - components/team/ChannelMembersPanel.tsx
  - components/team/ThreadPanel.tsx

change_class: structural
structural_rationale: the 2026-12-16 change only scopes the thread lookup to the active Co-Lab (resolved like the sidebar and the channel page), so a thread listed in the sidebar opens instead of reading "DM thread not found". No layout, copy, styling or interaction changed; the rendered conversation is the existing DMView. A second 2026-12-16 change, copy only: the shared message box (components/team/MessageInput.tsx) drops the channel "#" before @-names, so a direct message reads "Message @Name" rather than "Message #@Name"; channels keep "#". The 2026-12-17 change lets the Members and Thread side panels float over the conversation on a phone (from the md breakpoint up they stay beside it), so a narrow screen keeps the message box and conversation readable; the panels' content and permissions are unchanged.

principles:
  - MAIA_SOVEREIGNTY_INVARIANTS — a member sees only threads they belong to, inside a Co-Lab they hold a role in
  - INHABITABLE_ARCHITECTURE_STANDARD — a direct conversation is its own room inside Co-Lab, not a view of another room

reference_surfaces:
  - docs/design/contracts/house-continuity-thresholds.md
  - docs/design/contracts/colab-invite-acceptance.md

shared_with_house: the Co-Lab shell and its sidebar, including the direct House return the sidebar already carries.
distinct_to_room: a private conversation between named members of one Co-Lab; nothing in it is visible to anyone outside the thread.
---

# Co-Lab Direct Messages

Covers the page that opens one direct conversation in Co-Lab. Membership and
Co-Lab scope are enforced server-side (`listDMThreads(memberId, teamId)`), so a
thread from another Co-Lab, or one the member does not belong to, is never shown.

An experiential contract (screenshots and a lived walk) is due the first time
this page's look or behaviour changes.
