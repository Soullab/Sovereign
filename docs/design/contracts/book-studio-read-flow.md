---
# ── Identity ────────────────────────────────────────────────────────────────
# STATUS: DRAFT — awaiting founder approval (drafted 2026-12-13 for BOOK-AUTH-01).
room: Book Studio — Read Flow (Elemental Alchemy reader)
human_activity: reading — a visitor meeting the book; a member reading it whole

surfaces:
  - app/book-studio/read/**
  - app/book-studio/book/**
  - app/book-studio/_lib/**
  - app/book-studio/render/**
  - app/book-studio/drafts/**

change_class: experiential

# ── Governing law ───────────────────────────────────────────────────────────
principles:
  - MARKETING_CLAIM_DISCIPLINE — a "preview" is exactly the preview; the button says what the reader will meet
  - MAIA_SOVEREIGNTY_INVARIANTS — the reader chooses to go further; nothing is withheld by surprise
  - Founder rulings 2026-12-13 (BOOK-AUTH-01) — public preview is the Preface through Chapter 1 of the sale edition; the complete published book is for signed-in members; evolving manuscripts and unpublished editions are never served

reference_surfaces:
  - app/book-studio/read/page.tsx (the existing Read Flow — cover, metadata, typographic register)
  - app/book-studio/_lib/StudioMarkdown.tsx (the studio's reading typography)
  - components/landing/BookAnnouncement.tsx ("Read free preview" — the public door into this room)

# ── The House / Room split ──────────────────────────────────────────────────
shared_with_house: the Soullab Press register — warm charcoal, amber accents, Crimson body, the holoflower eyebrow; sign-in is the House's one door and returns the reader to the same page
distinct_to_room: this is a reading room for a published book — quiet, cover-led, no dashboard or AI framing; the only change of state a reader meets is the gentle invitation at the end of the preview

# ── Evidence ────────────────────────────────────────────────────────────────
screenshot_desktop: docs/design/contracts/screenshots/book-preview-desktop.png
screenshot_mobile: docs/design/contracts/screenshots/book-preview-mobile.png
experience_verification: >-
  Walked signed out on a local dev build of the candidate (2026-12-13), desktop 1280×900 and
  mobile 390×844. The page opens as before (eyebrow, cover, title, author). It reads through the
  Preface and Chapter 1 to "An Infinite Embrace" and ends with one line, "Sign in to read the
  complete book", linking to /signin?next=/book-studio/read. No Chapter 2 text is present in the
  page, in an RSC request, or with the iOS-app header. Signed-in rendering of the complete
  edition is covered by unit tests and still needs a member walk on the candidate.
---

# Book Studio — Read Flow — Experience Contract

> **Draft for founder approval.** Written to carry the 2026-12-13 rulings on Elemental Alchemy.
> Nothing here is approved until the founder says so.

## What this room is for

A quiet place to read *Elemental Alchemy*. A visitor meets the book as it is sold: the cover, the
front matter, the Preface and the whole of Chapter 1, enough to know whether the book speaks to
them. A signed-in member reads the complete published edition in the same room, in the same
typography, without a second interface.

## Arrival

> **Elemental Alchemy — The Art of Living a Phenomenal Life · by Kelly W. Nezat**

The visitor arrives on the cover and reads downward. Nothing asks for anything until the preview
ends.

## Gestures

| Gesture | Language used | Why this wording |
|---|---|---|
| Continue past the preview (signed out) | "Sign in to read the complete book" | Plain and positive; says exactly what sign-in gives |
| Member, edition not yet in place | "The complete book will be here soon." | Honest, calm, no error language |
| Enter immersive reading | (existing quiet link to /book-studio/book) | Unchanged |

## Forbidden here

- Calling the preview "free book" or implying the whole book is free to the public
- Paywall language, countdowns, or urgency
- Serving any evolving manuscript or unpublished edition
- AI framing on the reading surface

## The two brand tests

**Same house?** Yes — the same Soullab Press register as the existing Read Flow; only the length of
text and one closing line differ for signed-out readers.

**Distinct room?** Yes — a cover-led reading room for a published book, unlike the Writer's Studio
worktable where the author drafts.
