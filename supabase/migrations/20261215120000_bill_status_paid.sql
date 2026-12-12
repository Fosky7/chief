-- Allow the admin payout action to take effect.
--
-- The review queue's "Mark paid to biller" action writes status = 'paid'
-- (src/services/admin.ts: markPaidToBiller). The public.bill_status enum
-- created in 001_profiles_bills_donations.sql only defined
-- ('pending','approved','rejected','funded'), so that write failed with
-- "invalid input value for enum bill_status: paid" and the review card stayed
-- in its payout state for ever.
--
-- Additive and idempotent: no existing value, row or policy is removed.
-- The value is added in its own migration (committed before any later use), as
-- Postgres forbids referencing a freshly added enum value in the same
-- transaction.

do $$
begin
  if exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'bill_status' and n.nspname = 'public'
  ) then
    alter type public.bill_status add value if not exists 'paid';
  end if;
end $$;

comment on type public.bill_status is
  'Bill lifecycle: pending -> approved -> funded -> paid (or rejected). The paid state is written by the admin payout action.';
