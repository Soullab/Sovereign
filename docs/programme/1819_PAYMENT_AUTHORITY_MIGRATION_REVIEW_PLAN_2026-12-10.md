# #1819 · Payment authority migration — independent review plan (2026-12-10)

**Authority:** founder instruction "Deploy both fixes" (2026-12-10), for the private
#1819 payment-authorization and member-settings fixes. This plan governs only the
review of the one production-pending migration. It confers no other authority.

**Old reader (running in production):** `2f26fbd4c02be73323dcabd737590ec2c3617956`
**Target reader:** the commit that contains this plan.
**Deploy lane:** `scripts/deploy-production.sh deploy <target>` — migrate while the old
reader is live, then swap to the target reader.

## Production-pending migration (exactly one)

`database/migrations/20261210000001_stripe_payment_authority.sql`

It is additive:

1. creates `stripe_checkout_intents` (server record of each created Checkout Session);
2. creates partial unique indexes on `members(stripe_customer_id)` and
   `members(stripe_subscription_id)` where not null;
3. creates `stripe_webhook_events` (once-only webhook ledger).

Harness observation, read-only, 2026-12-10: production `members` has 0 duplicate
non-null `stripe_customer_id` and 0 duplicate non-null `stripe_subscription_id`;
1 member has a linked customer. The migration was applied, re-applied, exercised and
rolled back on a throwaway PostgreSQL database with a minimal `members(id uuid,
stripe_customer_id text, stripe_subscription_id text)` table.

## Minimum physical Reads

Target paths (bundle root):

- `docs/programme/1819_PAYMENT_AUTHORITY_MIGRATION_REVIEW_PLAN_2026-12-10.md` (this plan)
- `MIGRATION_COMPATIBILITY_CONTEXT.json`
- `database/migrations/20261210000001_stripe_payment_authority.sql`
- `database/migrations/20261210000001_stripe_payment_authority_rollback.rollback`
- `lib/stripe/paymentAuthority.ts`
- `app/api/stripe/webhook/route.ts`
- `scripts/run-sql-migrations.sh`

Old reader paths (under `old-reader/<old reader SHA>/`):

- `app/api/stripe/webhook/route.ts` — the only old-reader code that writes
  `members.stripe_customer_id` / `members.stripe_subscription_id`
  (harness-observed by repository search; record as a limitation if you rely on it).

## Independent review questions

1. Is the migration additive only? Does it alter, drop or rewrite any existing column,
   row or constraint?
2. Will it apply on production PostgreSQL where `members.id` is UUID (FK types, syntax,
   `IF NOT EXISTS` idempotency)? Can the unique indexes fail to build given the stated
   duplicate counts?
3. Old-reader compatibility in the migrate→swap window: the old reader does not know the
   two new tables. Can any old-reader write now fail because of the new unique indexes,
   and if so is the failure safe (for example, a webhook 5xx that Stripe retries) rather
   than a silent loss?
4. Does any constraint block member account deletion (`ON DELETE` behaviour)?
5. Failure prefixes: the migration runner applies each file as a unit. If the migration
   fails part-way, what state can production be left in, and is the old reader
   compatible with it?
6. Is the rollback file correct and safe, and is it needed for a code rollback?

APPROVED, REVISE and BLOCKED are all lawful verdicts.
