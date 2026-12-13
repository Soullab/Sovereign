# Member Isolation Gate

**Status:** permanent release acceptance gate (founder direction, 2026-12-11).
**Runs in:** `npm run ci:sovereignty` (bound to CI by `.github/workflows/sovereignty-gate.yml`),
and by hand before any release: `npm run test:member-isolation`.

## The property

No person can read, continue, create, change or remove anything that belongs to another
member by naming that member, their conversation or their content in a request.

- A route acts only for the member resolved from the verified session
  (`lib/auth/getMemberFromRequest.ts`). A member id, curator id or session id supplied in a
  body, query string or header is never identity.
- A request with no verified member is refused before any member-keyed read or write.
- No response to an anonymous caller, or to another member, carries a member's internal
  id. Public authorship is a display name.
- Per-conversation server state is keyed by member **and** session, never session alone.

## What the suite covers today

| Test | Surface |
|---|---|
| `app/api/sovereign/app/maia/list/__tests__/guestIsolation.test.ts` | MAIA chat (live and dormant routes), safety check-in, per-session state |
| `app/api/community/posts/__tests__/memberIdentity.test.ts` | Community posts |
| `app/api/community/__tests__/memberIso04.test.ts` | Community stats, book "ask MAIA" |
| `app/api/commons/contributions/__tests__/noMemberId.test.ts` | Commons public listing |
| `app/api/commons/contributions/__tests__/memberIso05.test.ts` | Commons contributions, offerings, orientation, review |
| `app/api/community/__tests__/memberIsolation.test.ts` | Community stats, posts, Commons post gate (real session resolution) |
| `__tests__/community-api-access-matrix.test.ts` | `/api/community/*` is mapped; member-scoped routes refuse a signed-out caller |
| `app/api/community/__tests__/bookAuth.test.ts` | Elemental Alchemy custody: repo holds the preview only; complete sale edition for members from private storage; founder-only exports outside public/ |
| `app/book-studio/__tests__/bookPagesEdition.test.ts` | Read Flow pages: preview signed out, complete sale edition signed in |

Each test executes the real handler and was checked against the previous code: it must
fail there. A new test added to this gate carries the same proof.

## Adding a surface

When a route starts handling member-owned data, add a test here that executes the handler
as one member while naming another, and as nobody, and asserts the other member is never
touched. Add its path to `test:member-isolation` in `package.json`.

## Not yet covered

Voice and scribe routes, Co-Lab and Circles membership, conversation summaries, memory
retrieval, browser storage, and account transitions (sign-out then sign-in as someone
else on the same device; guest to member). These are the next additions.
