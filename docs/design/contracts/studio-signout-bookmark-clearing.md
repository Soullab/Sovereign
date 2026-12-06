---
room: Sign-out (House account menu, Studio account menu and /signout)
human_activity: a member signing out of Soullab on this device
surfaces:
  - app/house/AccountMenu.tsx
  - components/studio/AccountPopover.tsx
  - app/signout/page.tsx
change_class: structural
structural_rationale: The only change to each surface is one added call, clearLivingBookmarks(), in its existing sign-out step, before the redirect it already makes. It removes the Writer's Studio Living Bookmark entries (lib/writersStudio/livingBookmark.ts, keys beginning ws:bookmark:v1:) from this device's localStorage. These entries are cursor and scroll numbers only, with no text. The shared sign-out helpers (clearAuthState, betaSession.clearSession, authContext.signOut) already make the same call. Nothing a member sees changes on any of these surfaces: no copy, layout, control, order, timing or destination. Sign-out simply leaves less of the member on the device.
principles:
  - MAIA_SOVEREIGNTY_INVARIANTS — a member's traces leave the device when they sign out; nothing is kept for another account to find
  - CAPABILITY HONESTY — "Sign out" does what a member expects it to do on a shared device
reference_surfaces:
  - app/house/AccountMenu.tsx — the House rail's account menu (Settings, Security, Sign out): the account menu members reach
  - components/studio/AccountPopover.tsx — the existing Studio account menu and its sign-out step
  - app/signout/page.tsx — the existing sign-out page
  - lib/writersStudio/livingBookmark.ts — what is cleared and why (PR #2577, Unit 3 of WS-CONTINUOUS-EDITORIAL-01)
shared_with_house: sign-out clears this device's member state through the same helpers everywhere
distinct_to_room: none; this contract adds no experience to any of these surfaces
---

# Sign-out — Structural Experience Contract (Living Bookmark clearing)

This contract places the House account menu, the Studio account menu and the `/signout` page under the design canon for one structural change. The founder authorized it on 2026-12-06, and added the House account menu the same day after review found the Studio account menu is not mounted.

Each surface already removes its own sign-in keys when a member signs out. Each now also calls `clearLivingBookmarks()`, so the Writer's Studio's cursor and scroll positions leave the device at sign-out, as they already do through the shared sign-out helpers.

Members see the same menus and the same page as before. In the House menu the clear runs only after the server has ended the session, exactly where its own keys are removed.

Any future change that a member can see on any of these surfaces needs an experiential contract with screenshots.
