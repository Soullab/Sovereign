---
room: Soullab Shell
human_activity: inhabiting any Soullab room within one coherent visual and platform field

surfaces:
  - app/layout.tsx
  - components/BetaBanner.tsx
  - components/providers/SystemHealthProvider.tsx

change_class: structural
# 2026-10-31: the opening `---` was missing, so the gate never read this
# contract. It was restored during the production-lineage reconciliation.
structural_rationale: >-
  The current change to app/layout.tsx is production's b27c92d69. It skips the
  global audio unlock inside the Session Room, so the shell does not touch
  that room's own media lifecycle. On this branch the file is byte-identical
  to production 9856e27f7. It adds no navigation, layout or room content.
  2026-11-05: components/BetaBanner.tsx (the shell's floating BETA note, mounted in
  app/layout.tsx) joins this contract. On phones it moved from the top-right corner,
  where it covered the Room picker and House links (founder iPhone screenshots), to the
  bottom centre; md and wider keep the top-right corner. Same text, same non-interactive
  note; placement only.
  2026-12-10: components/providers/SystemHealthProvider.tsx (mounted in app/layout.tsx; it
  renders the shell's "Emergency Mode Active" notice) joins this contract. The notice was
  showing on every page from browser-local conditions (no service worker, an empty offline
  cache, one slow check) while the server was healthy (founder screenshot). It now shows
  only when this browser cannot reach the server. Same text and placement; trigger only.
principles:
  - SOULLAB_PLATFORM_IDENTITY_CANON_2026-09-28 — Soullab remains the platform while rooms remain distinct
  - INHABITABLE_ARCHITECTURE_STANDARD — the shared shell frames a room without becoming the room
  - AIN-CABIN-RUNTIME-01 — offline Cabin mode changes transport origin without changing room identity
  - SOULLAB_READABILITY_STANDARD — shared identity and orientation remain legible without adding ambient controls

reference_surfaces:
  - app/house/page.tsx
  - app/maia/page.tsx
  - docs/design/contracts/house-room.md
  - docs/design/contracts/maia-room.md

shared_with_house: Soullab identity, restrained spatial language, common accessibility and platform framing
distinct_to_room: the shell never supplies room-specific semantic content, Work identity, memory, or MAIA interpretation

experience_verification: Offline Cabin packaging was witnessed on a local standalone Next runtime. The root shell metadata uses the loopback Cabin origin in offline builds and the production origin in connected builds. No room navigation or member-facing layout redesign is introduced by this change.

---

# Soullab Shell — Experience Contract

## What this contract governs

The root layout is the common membrane around Soullab rooms. It carries platform identity, accessibility foundations, shared providers, and global metadata.

It is not itself a room and must not become a second navigation system.

## Cabin rule

When the build is explicitly MAIA_CABIN_MODE=offline, URL-bearing metadata resolves against the local Cabin origin rather than soullab.life.

This is transport containment only.

It does not:

- change the visual identity;
- create a second MAIA;
- carry Work or manuscript context;
- grant access;
- alter room-specific meaning.

Connected builds retain the existing production metadata origin.

## Forbidden

- remote metadata roots in an offline Cabin build;
- hidden cloud fallback;
- shell-level semantic interpretation;
- room-specific controls added to the root layout merely because the shell is shared.
