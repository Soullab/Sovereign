---
room: Billing and Renewal Honesty
human_activity: knowing, before paying, exactly what renews and how to stop it — and being able to stop it, in plain language, without hunting
surfaces:
  - app/maia/membership/page.tsx
  - app/patrons/page.tsx
  - app/terms/page.tsx
change_class: experiential
principles:
  - MARKETING_CLAIM_DISCIPLINE — "Cancel anytime" is only said where a real way to cancel is stated beside it; every price and term on these pages must be true of what runs today
  - MAIA_OATH — no manipulation: renewal is disclosed at the point of decision, not after it
  - MAIA_SOVEREIGNTY_INVARIANTS — leaving is as easy as joining; the member's own session decides whose subscription opens, nothing else
  - SOULLAB_READABILITY_STANDARD — renewal lines and the cancel answer are readable against their surface, not fine print
  - SOULLAB_THEME — each page keeps its existing field; one quiet control, no new palette
reference_surfaces:
  - app/maia/membership/page.tsx — the shipped membership page whose cards, toggle and voice this change preserves
  - app/patrons/page.tsx — the shipped patrons page; only the line under the join button changes
  - docs/design/contracts/privacy-policy.md — the sibling legal-page contract, for the same plain voice and card hierarchy on /terms
  - docs/canon/MARKETING_CLAIM_DISCIPLINE.md — the test each added sentence is held to
shared_with_house: the membership page's ivory field and tier cards, the patrons page's dark field, and the Terms page's navy cards are all unchanged; the added text uses each page's existing type scale and muted tones; one plain bordered control, no new accent
distinct_to_room: this is not a room but the honest edge of three existing pages — the place where money is asked for. What is particular is placement: the renewal sentence sits directly under each recurring button, and the answer to "manage or cancel" appears where the member clicked, never at the top of the page out of view
screenshot_desktop: docs/design/contracts/screenshots/billing-renewal-honesty-desktop.png
screenshot_mobile: docs/design/contracts/screenshots/billing-renewal-honesty-mobile.png
experience_verification: "2026-12-05, local only (throwaway Postgres, schema copied, zero real rows; next dev on 127.0.0.1:3103; no Stripe key, so no Stripe call is possible). Walked as FICTIONAL member fictional_b (a fictional Stripe customer id on the row) through the real /signin form. /maia/membership: each paid button carries 'Renews automatically at $12 every month until you cancel. Cancel anytime from this page.'; switching to Annual changes both lines to $120 and $350 every year. 'Manage or cancel subscription' is reachable below the cards. Clicking it with no portal available first showed its answer in the page-top notice, out of view on desktop and mobile — the walk caught this, and the answer now appears directly under the button (screenshots billing-renewal-honesty-desktop/mobile.png). A signed-in member with no Stripe customer gets 'No membership subscription is linked to this account…' (API witness 404). /patrons: renewal line under 'Join as Supporter' tracks the slider ($20 every month), followed by the real cancel path (write to hello@soullab.life) and a Billing terms link (…-patrons-desktop/mobile.png). /terms#billing: the Payments, Renewal and Cancellation section renders in the existing card style with prices matching the membership page; no horizontal overflow at 1280 or 390 (…-terms-desktop/mobile.png). Also on disk: …-membership-desktop/mobile.png (renewal line under the Personal button). Not yet witnessed: the Stripe portal itself (needs a test-mode key and the portal enabled in the Stripe dashboard), the native iOS app, and the current-tier card's own manage link (the tier shown there comes from the device cache, which a fresh sign-in did not populate)."
---

# Billing and Renewal Honesty — Experience Contract

## What this room is for

Not a room: the honest edge of the three pages where Soullab asks for money. A person
deciding whether to pay can see, beside the button, what will be charged, how often,
and that it continues until they stop it. A member who wants to stop can find the way
on the same page, and gets a real answer where they clicked, even when the online
portal can't help yet. The Terms say the same thing in one plain section.

## Arrival

> **Renews automatically at $12 every month until you cancel. Cancel anytime from this page.**

Under every recurring button. On /patrons the line follows the slider's amount and
names the actual way to cancel.

## Gestures

| Gesture | Language used | Why this wording |
|---|---|---|
| Manage | "Manage or cancel subscription" | Names the act people look for — cancel — instead of hiding it behind "Billing" or "Account" |
| Disclose | "Renews automatically at {price} every {interval} until you cancel." | What, how often, until when; the three facts a person needs at the decision |
| Cannot help | "Managing your subscription online isn't available right now. Write to hello@soullab.life and we'll cancel or change it for you before the next charge." | Never a dead end; a human path with a commitment, shown where the member clicked |
| Patron cancel | "To cancel, write to hello@soullab.life and we'll stop it before the next charge" | Patron contributions are not yet linked to an account; saying "Cancel anytime" without a way would be untrue |

## Forbidden here

- "Cancel anytime" without a stated way to cancel
- renewal terms only after checkout, or only in the Terms
- a cancel path that needs more steps than joining
- retention copy, guilt framing or "are you sure you want to lose…" on the way out
- any caller-chosen account in the portal request

## The two brand tests

**Same house?** Yes. Each page keeps its own existing field, cards and type; the
additions are a sentence and one plain control in the page's muted tone.

**Distinct room?** It is deliberately not a room. What a member should feel is that
money at Soullab is spoken about plainly, at the moment it matters.
