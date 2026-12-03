-- =====================================================================
-- Promote efosatrader@gmail.com to admin + enforce admin access in the
-- database (RLS policies, helper function, privilege-escalation guard).
--
-- Additive, idempotent and safe to re-run:
--   * creates the profile row if the auth account exists without one,
--   * promotes ONLY efosatrader@gmail.com and never demotes anyone,
--   * keeps existing public / owner / donor read paths intact,
--   * makes admin-only reads and writes fail for signed-out and non-admin
--     sessions, so hiding the dashboard is never the only protection.
--
-- public.profiles.role is the single source of truth; client-controlled auth
-- metadata (user_metadata) is never trusted for admin access.
-- =====================================================================

-- ---------------------------------------------------------------------------
-- 1. Backfill missing profile rows and sync e-mails (never overwrite with NULL).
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

  update public.profiles p
  set email = u.email
  from auth.users u
  where p.id = u.id
    and u.email is not null
    and p.email is distinct from u.email;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Promote the designated account by e-mail. No-op until the account has
--    signed up; other admins are never touched or demoted.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.profiles') is null
     or to_regclass('auth.users') is null then
    raise notice 'profiles or auth.users unavailable; skipping admin promotion';
    return;
  end if;

  update public.profiles p
  set role = 'admin'::public.user_role
  from auth.users u
  where p.id = u.id
    and lower(u.email) = lower('efosatrader@gmail.com')
    and p.role::text is distinct from 'admin';
end $$;

-- ---------------------------------------------------------------------------
-- 3. Admin check helper. Reads public.profiles only and answers only for the
--    caller's own authenticated uid, so it cannot probe another account.
--    Returns false when signed out.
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

revoke all on function public.is_admin(uuid) from public;
revoke all on function public.is_admin(uuid) from anon;
grant execute on function public.is_admin(uuid) to authenticated;
grant execute on function public.is_admin(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Profiles: owner access plus admin moderation; anonymous callers get
--    nothing. A signed-in non-admin changing a role raises 42501.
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

revoke all on public.profiles from anon;
grant select, update on public.profiles to authenticated;
grant all on public.profiles to service_role;

-- ---------------------------------------------------------------------------
-- 5. Bills: admin review reads/writes in addition to the existing public and
--    owner policies.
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

revoke insert, update, delete on public.bills from anon;
grant select on public.bills to anon;
grant select, insert, update on public.bills to authenticated;
grant all on public.bills to service_role;

-- ---------------------------------------------------------------------------
-- 6. Admin review queue. A signed-in non-admin gets SQLSTATE 42501 ("Admin
--    role required"); anonymous callers have no EXECUTE right and get
--    "permission denied for function" — an error, never rows.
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
    order by b.created_at asc;
end;
$$;

revoke all on function public.admin_review_queue() from public;
revoke all on function public.admin_review_queue() from anon;
grant execute on function public.admin_review_queue() to authenticated;
grant execute on function public.admin_review_queue() to service_role;

-- ---------------------------------------------------------------------------
-- 7. Donations: admin oversight reads alongside the existing donor/owner reads.
-- ---------------------------------------------------------------------------
alter table public.donations enable row level security;

drop policy if exists donations_admin_select on public.donations;
create policy donations_admin_select
on public.donations
for select
to authenticated
using (public.is_admin());

revoke all on public.donations from anon;
grant select on public.donations to authenticated;
grant all on public.donations to service_role;
