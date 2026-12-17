---
room: Soul Portrait — send panel
human_activity: A practitioner delivering a finished Soul Portrait to the person it was written for, with that person's consent recorded, and emailing the private link only to someone who agreed to receive it.
surfaces:
  - components/soulPortrait/SendPortraitPanel.tsx
change_class: experiential
principles:
  - MAIA_SOVEREIGNTY_INVARIANTS — a portrait about one person reaches only people that person agreed to; consent is attested, never inferred
  - CONSTITUTIONAL_DIRECTION_OF_AUTHORITY — the practitioner attests consent; the system does not manufacture it on re-send
  - MEMORY_CONSENT — only a keyed fingerprint of the recipient's address is kept, never the address
reference_surfaces:
  - docs/design/contracts/soul-portrait-generate.md
shared_with_house: the portrait's green and gold delivery card, the same consent sentence shape as the first send, one primary action
distinct_to_room: the only place a portrait leaves Soullab by email. A new address asks for its own consent in place, beside the field, and says that the portrait will from then on only go to that address.
screenshot_desktop: docs/design/contracts/screenshots/soul-portrait-send-new-recipient-desktop.jpg
screenshot_mobile: docs/design/contracts/screenshots/soul-portrait-send-new-recipient-mobile.jpg
experience_verification: 2026-12-05 local walk on walk.localhost:3021 (branch feature/practitioner-mail-via-soullab-20261205, local dev database, in-memory mail provider so nothing left the machine) as the seeded Demo Practitioner, approved locally, on a synthetic test portrait whose text is all placeholder wording. First send to first@example.invalid with consent ticked showed "Email accepted for delivery". Emailing again to second@example.invalid did not send; the checkbox "This address hasn't received Test Client's portrait before. The person at this address has agreed to receive it. From now on the portrait can only be emailed here." appeared and Send stayed disabled until it was ticked; then it sent. A re-send to the same address typed with different capitals went straight through. A request carrying the panel's automatic consentAttested flag for a new address was refused (409). The lock table holds a fingerprint only. Desktop captured at 1280 wide and phone at 375 wide; on the phone the site-wide floating MAIA button overlaps the end of the checkbox's last line. Not the founder's own experiential acceptance.
---

# Soul Portrait — send panel — Experience Contract

## What this room is for

Delivering a finished portrait to the person it is about. The practitioner confirms
that person's consent, a private link is made, and the link can be emailed. Once
emailed, the portrait goes only to that address unless the practitioner confirms
that someone new has agreed to receive it.

## Arrival

> **Deliver Test Client's portrait** — "Sending creates a private, unlisted link that Test Client can open without an account."

## Gestures

| Gesture | Language used | Why this wording |
|---|---|---|
| First send | consent sentence + "Send portrait" | consent is the practitioner's attestation, made once, in words |
| New address | "This address hasn't received … before. The person at this address has agreed to receive it." | states the fact and asks for consent where the address is typed |
| Not approved yet | "The link is ready, but the email was not sent: your email sending is awaiting Soullab approval." | the link still works; the reason is plain |
| Limit reached | "The link is ready, but the email was not sent: today's sending limit has been reached." | no error language for an expected limit |

## Forbidden here

- treating an earlier consent as consent for a different person
- sending to a new address without the practitioner's explicit confirmation
- storing or showing the recipient's address beyond this screen

## The two brand tests

**Same house?** Yes: the same delivery card, colours and consent wording as the first send in this panel.

**Distinct room?** Yes: it is the portrait's single exit by email, and the consent ask lives beside the address field.
