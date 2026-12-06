---
room: Sign-out and account closing (every place that removes the sign-in record)
human_activity: a member signing out of Soullab on this device, closing their account, or being asked to sign in again (expired, invalid or migrated session)
surfaces:
  - app/house/AccountMenu.tsx
  - app/studio/account/page.tsx
  - components/account/AccountSettings.tsx
  - components/studio/AccountPopover.tsx
  - app/signout/page.tsx
  - app/maia/page.tsx
  - app/field/talk/page.tsx
  - app/onboarding/page.tsx
  - app/debug/auth/page.tsx
  - app/welcome-back/page.tsx
change_class: structural
structural_rationale: The only change to each surface is one added call, clearLivingBookmarks(), right after the step where it already removes the sign-in record (beta_user), before the redirect it already makes. It removes the Writer's Studio Living Bookmark entries (lib/writersStudio/livingBookmark.ts, keys beginning ws:bookmark:v1:) from this device's localStorage. These entries are cursor and scroll numbers only, with no text. The shared sign-out helpers (clearAuthState, betaSession.clearSession, authContext.signOut) already make the same call. Nothing a member sees changes on any of these surfaces: no copy, layout, control, order, timing or destination. Sign-out simply leaves less of the member on the device.
principles:
  - MAIA_SOVEREIGNTY_INVARIANTS — a member's traces leave the device when they sign out; nothing is kept for another account to find
  - CAPABILITY HONESTY — "Sign out" does what a member expects it to do on a shared device
reference_surfaces:
  - app/house/AccountMenu.tsx — the House rail's account menu (Settings, Security, Sign out): the account menu members reach
  - components/studio/AccountPopover.tsx — the existing Studio account menu and its sign-out step
  - app/studio/account/page.tsx — the Studio account page and its sign-out button
  - components/account/AccountSettings.tsx — account settings (at /account/settings); the clear runs only after the server confirms the account is closed
  - app/signout/page.tsx — the existing sign-out page
  - app/maia/page.tsx, app/field/talk/page.tsx, app/onboarding/page.tsx — forced re-sign-in and session-migration steps that remove the sign-in record
  - app/debug/auth/page.tsx — the auth debug panel's clear and sign-out
  - app/welcome-back/page.tsx — "start fresh", which wipes this device's storage and returns to sign-in
  - lib/writersStudio/__tests__/livingBookmarkAccountLifecycle.test.ts — the one rule, checked across app/, components/ and lib/
  - lib/writersStudio/livingBookmark.ts — what is cleared and why (PR #2577, Unit 3 of WS-CONTINUOUS-EDITORIAL-01)
shared_with_house: sign-out clears this device's member state through the same helpers everywhere
distinct_to_room: none; this contract adds no experience to any of these surfaces
---

# Sign-out — Structural Experience Contract (Living Bookmark clearing)

This contract places the House account menu, the Studio account menu and page, the `/signout` page and account settings' account closing under the design canon for one structural change. The founder authorized it on 2026-12-06. The same day the founder added the House account menu (the Studio account menu is not mounted), then the Studio account page's sign-out and account closing in account settings (security review).

**One rule** (founder 2026-12-06, "Yes, one rule"): every code path that removes the sign-in record also calls `clearLivingBookmarks()` right after, in the same function. That covers sign-out, account closing, forced re-sign-in and session migration alike. A repository-wide test enforces it, so a new path that removes the sign-in record fails until it clears too.

A Studio left open in another tab of the same browser pauses and clears too when the sign-in record is removed elsewhere, and a late write of the same sign-in record (a session step still in flight) does not resume saving.

Members see the same menus and the same page as before. In the House menu the clear runs only after the server has ended the session, exactly where its own keys are removed.

Any future change that a member can see on any of these surfaces needs an experiential contract with screenshots.
