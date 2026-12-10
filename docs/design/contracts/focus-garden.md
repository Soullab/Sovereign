---
room: Focus Garden
human_activity: a practitioner meeting an obstacle — naming it, passing three gates, choosing one small step — and deciding for themselves whether to keep it or place it in their Field
surfaces:
  - components/ganesha/FocusGarden.tsx
change_class: experiential
principles:
  - MAIA_OATH — nothing the person wrote is kept unless they choose to keep it; nothing is placed in their Field without their click
  - INHABITABLE_ARCHITECTURE — the garden is a contemplative practice, not a task funnel (docs/internal/STEWARDSHIP_MODEL.md, Ganesha in the System)
reference_surfaces:
  - docs/design/contracts/studio-field.md
shared_with_house: the Studio's amber/sand palette, Ganesha's voice, and the House rule that human authority remains human
distinct_to_room: the garden turns a block into a gate; keeping it and sending it to the Field are two separate, explicit, default-off choices
screenshot_desktop: docs/design/contracts/screenshots/focus-garden-desktop.png
screenshot_mobile: docs/design/contracts/screenshots/focus-garden-mobile.png
experience_verification: Checked 2026-12-10 by a scripted local walk (desktop 1440x900, mobile 390x844) against an empty test database with a test practitioner — no member data. From Studio Tasks, Help me decide → Enter Focus Garden → obstacle → three gates → "Your One Thing". Seen - "Keep this obstacle and step" present and unticked by default; "Add to my Field" hidden until it is ticked; completing unticked stored nothing (0 rows); completing ticked stored one kept pattern; "Add to my Field" showed "Added to your Field (Needs attention)." and the note "<obstacle> → <step>" appeared in the Field's Needs attention; no console errors. Checkbox restyled to the house amber with spacing after the first walk; screenshots retaken. Not yet witnessed by a practitioner on their own device or in production. Seen, not changed here - the modal sits off-centre on wide desktop and the "Insight" pill draws above the backdrop.
---

# Focus Garden — Experience Contract

## What this room is for

A practitioner stuck on something meets Ganesha's three gates and leaves with one
small step of their own. The garden keeps nothing unless they ask it to.

## Forbidden here

- storing the person's obstacle, answers or step without their explicit "Keep this"
- placing anything in the Field without their explicit "Add to my Field"
- system-written reframes or insights presented as theirs
