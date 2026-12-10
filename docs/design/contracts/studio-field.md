---
room: Studio Field
human_activity: a practitioner tending their own field — placing what they choose into Important / Needs attention / Emerging, and seeing their own day, people, and notes
surfaces:
  - app/studio/field/page.tsx
change_class: structural
principles:
  - INHABITABLE_ARCHITECTURE — the Field is a workspace the practitioner works in, not a dashboard of system judgments
  - MAIA_OATH — the Field shows only what the practitioner wrote or chose; no computed ranking, scores, inferences or suggestions (docs/specs/PERSONAL_FIELD_REDESIGN_2026-06-15.md)
reference_surfaces:
  - docs/design/contracts/studio-home.md
  - docs/design/contracts/studio-maia.md
shared_with_house: the Studio shell, restrained interface, and the House rule that human authority remains human
distinct_to_room: the Field is the practitioner's own curated attention space; Workspace (chosen) and Pulse (noticed) remain two deliberate separate experiments (PR #482)
structural_rationale: Live-field work (Studio Field Phase 1, founder-authorized) changes plumbing only in its first units — an SSE subscription that re-runs the page's existing loads, and server persistence of day-scoped values the page already shows. No layout, copy, palette or interaction gesture changes in these units. Two later units add small visible text only — a line on the MAIA banner naming what it brings ("Brings your weather and Important cards") and a quiet "couldn’t refresh" status label — with no layout, palette or gesture change. These were NOT verified on a device or screenshotted: experience verification is pending a founder/device witness, and this contract does not claim it.
---

# Studio Field — Experience Contract

## What this room is for

The practitioner's own field. It surfaces only what they wrote or chose.

## Forbidden here

- system-computed ranking, scores, inferences or suggestions
- merging the Workspace and Pulse stores
- content-bearing live events (the change stream carries a version only)
