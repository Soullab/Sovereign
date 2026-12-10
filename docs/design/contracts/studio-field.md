---
room: Studio Field
human_activity: a practitioner tending their own field — placing what they choose into Important / Needs attention / Emerging, and seeing their own day, people, and notes
surfaces:
  - app/studio/field/page.tsx
change_class: experiential
principles:
  - INHABITABLE_ARCHITECTURE — the Field is a workspace the practitioner works in, not a dashboard of system judgments
  - MAIA_OATH — the Field shows only what the practitioner wrote or chose; no computed ranking, scores, inferences or suggestions (docs/specs/PERSONAL_FIELD_REDESIGN_2026-06-15.md)
reference_surfaces:
  - docs/design/contracts/studio-home.md
  - docs/design/contracts/studio-maia.md
shared_with_house: the Studio shell, restrained interface, and the House rule that human authority remains human
distinct_to_room: the Field is the practitioner's own curated attention space; Workspace (chosen) and Pulse (noticed) remain two deliberate separate experiments (PR #482)
screenshot_desktop: docs/design/contracts/screenshots/studio-field-desktop.png
screenshot_mobile: docs/design/contracts/screenshots/studio-field-mobile.png
experience_verification: Studio Field Phase 1 (founder-authorized 2026-12-10) changes what the practitioner experiences — the Field updates live, day weather/inspiration follow them across devices, the MAIA banner says what it brings and opens MAIA with a visible editable draft, "open →" goes to the exact item, and a quiet "couldn't refresh" label replaces silent failure. Checked 2026-12-10 by a scripted local walk (desktop 1440x900, mobile 390x844) of the branch against an empty test database with a test practitioner — no member data. Seen - weather "Grounded" and an inspiration saved through the UI were stored on the account and visible from a second signed-in browser; a note added from the second browser appeared on the first in ~3.5s with no reload; the banner read "Brings your weather, what inspires you and Important cards"; MAIA opened at /studio/maia?draft=1 with the draft in the composer, unsent, and none of the text in the URL; no "couldn't refresh" label while loads succeeded. Extra screenshot - screenshots/studio-field-maia-draft-desktop.png. Not yet witnessed by a practitioner on their own device or in production; the long draft is clipped at the composer's bottom edge (scrollable). Pre-existing issues seen, not part of this change - the "Insight" pill overlaps the sidebar footer / mobile Home tab, the icon rail persists at mobile width.
---

# Studio Field — Experience Contract

## What this room is for

The practitioner's own field. It surfaces only what they wrote or chose.

## Forbidden here

- system-computed ranking, scores, inferences or suggestions
- merging the Workspace and Pulse stores
- content-bearing live events (the change stream carries a version only)
