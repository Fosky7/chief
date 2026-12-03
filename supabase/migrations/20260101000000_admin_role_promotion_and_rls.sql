-- Admin role promotion and database-enforced admin access.
--
-- Additive, idempotent, non-destructive: promotes ONLY the designated account,
-- never demotes an existing admin, and never removes a non-admin read/write
-- path the rest of the app depends on (public approved bills, owner reads,
-- owner inserts, donor donation reads).
--
-- The public.profiles.role column is the single source of truth for admin
-- access. Client-supplied auth metadata can never grant admin.

-- ---------------------------------------------------------------------------
-- 1. Make sure every auth user has a profile row before promoting.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.profiles') is null
     or to_regclass('auth.users') is null then
    raise notice 'profiles or auth.users unavailable; skipping profile backfill';
    return;
  end if;

  insert into public.profiles (id, email)
  select u.id, u.email
  from auth.users u
  left join public.profiles p on p.id = u.id
  where p.id is null
  on conflict (id) do nothing;

  -- Keep profile e-mails in sync with the auth record (never overwrite with null).
  update public.profiles p
  set email = u.email
  from auth.users u
  where p.id = u.id
    and u.email is not null
    and p.email is distinct from u.email;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Promote the designated owner account by e-mail. Idempotent, and no other
--    account is touched, so existing admins are never demoted.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.profiles') is null
     or to_regclass('auth.users') is null then
    raise notice 'profiles or auth.users unavailable; skipping admin promotion';
    return;
  end if;

  update public.profiles p
  set role = 'admin'
  from auth.users u
  where p.id = u.id
    and lower(u.email) = lower('efosatrader@gmail.com')
    and p.role::text is distinct from 'admin';
end $$;

-- ---------------------------------------------------------------------------
-- 3. Role check helper. A caller may only test its own authenticated uid, so
--    the function can never be used to probe another account's role. Returns
--    false (never true) when there is no authenticated session.
-- ---------------------------------------------------------------------------
create or replace function public.is_admin(uid uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select uid is not null
    and uid = auth.uid()
    and exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.role::text = 'admin'
    );
$$;

grant execute on function public.is_admin(uuid) to anon, authenticated;
grant execute on function public.is_admin(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Profiles: readable/updatable by the owner, and by admins for moderation.
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;

drop policy if exists profiles_select_own_or_admin on public.profiles;
create policy profiles_select_own_or_admin
on public.profiles
for select
to authenticated
using (id = auth.uid() or public.is_admin());

drop policy if exists profiles_update_own_or_admin on public.profiles;
create policy profiles_update_own_or_admin
on public.profiles
for update
to authenticated
using (id = auth.uid() or public.is_admin())
with check (id = auth.uid() or public.is_admin());

-- Privilege escalation guard: a signed-in non-admin can never change a role.
create or replace function public.prevent_role_self_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.role is distinct from old.role
     and auth.uid() is not null
     and not public.is_admin() then
    raise exception 'Admin role required'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_prevent_role_change on public.profiles;
create trigger profiles_prevent_role_change
before update on public.profiles
for each row execute function public.prevent_role_self_change();

-- ---------------------------------------------------------------------------
-- 5. Bills: review reads (every status) and review writes are admin-only,
--    enforced by policy in addition to the review-field trigger below.
-- ---------------------------------------------------------------------------
alter table public.bills enable row level security;

drop policy if exists bills_admin_select on public.bills;
create policy bills_admin_select
on public.bills
for select
to authenticated
using (public.is_admin());

drop policy if exists bills_admin_update on public.bills;
create policy bills_admin_update
on public.bills
for update
to authenticated
using (public.is_admin())
with check (public.is_admin());

-- Review-only fields stay admin-only even when another owner policy would let
-- a requester update ordinary bill details.
create or replace function public.enforce_admin_bill_review_fields()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null
     and (
       new.status is distinct from old.status
       or new.review_note is distinct from old.review_note
       or new.rejection_reason is distinct from old.rejection_reason
       or new.rejected_at is distinct from old.rejected_at
       or new.resubmission_count is distinct from old.resubmission_count
       or new.last_resubmitted_at is distinct from old.last_resubmitted_at
     )
     and not public.is_admin() then
    raise exception 'Admin role required for bill review actions'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists bills_enforce_admin_review_fields on public.bills;
create trigger bills_enforce_admin_review_fields
before update on public.bills
for each row execute function public.enforce_admin_bill_review_fields();

-- ---------------------------------------------------------------------------
-- 6. Admin review queue endpoint.
--
--    Calling it without an admin session raises a permission error (SQLSTATE
--    42501) instead of returning review data, so hiding the dashboard is never
--    the only protection. Anonymous callers have no EXECUTE privilege at all
--    and receive "permission denied for function" — also an error, never data.
-- ---------------------------------------------------------------------------
create or replace function public.admin_review_queue()
returns setof public.bills
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin role required'
      using errcode = '42501';
  end if;

  return query
    select b.*
    from public.bills b
    where b.status::text in ('pending', 'rejected', 'funded')
    order by b.created_at asc;
end;
$$;

revoke all on function public.admin_review_queue() from public;
revoke all on function public.admin_review_queue() from anon;
grant execute on function public.admin_review_queue() to authenticated;
grant execute on function public.admin_review_queue() to service_role;

-- ---------------------------------------------------------------------------
-- 7. Donations: admin oversight reads, plus the existing donor/owner reads.
-- ---------------------------------------------------------------------------
alter table public.donations enable row level security;

drop policy if exists donations_admin_select on public.donations;
create policy donations_admin_select
on public.donations
for select
to authenticated
using (public.is_admin());

-- ---------------------------------------------------------------------------
-- 8. Table privileges (RLS still applies on top of these).
-- ---------------------------------------------------------------------------
revoke all on public.profiles from anon;
grant select, update on public.profiles to authenticated;
grant all on public.profiles to service_role;

grant select, insert, update on public.bills to authenticated;
grant select on public.bills to anon;
grant all on public.bills to service_role;

revoke all on public.donations from anon;
grant select on public.donations to authenticated;
grant all on public.donations to service_role;
