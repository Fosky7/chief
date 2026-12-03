-- Final database contract for Chief admin authorization.
-- public.profiles.role is the sole source of truth for admin access.

-- Backfill any missing profile and synchronize auth-owned e-mail addresses.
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

-- Idempotently promote the requested account when it exists.
update public.profiles p
set role = 'admin'::public.user_role
from auth.users u
where p.id = u.id
  and lower(u.email) = lower('efosatrader@gmail.com')
  and p.role::text is distinct from 'admin';

-- Preserve normal profile creation while also making the requested promotion
-- effective if that auth account is created after this migration is applied.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  requested text := coalesce(new.raw_user_meta_data ->> 'role', 'donor');
  chosen text;
begin
  if lower(coalesce(new.email, '')) = lower('efosatrader@gmail.com') then
    chosen := 'admin';
  elsif requested in ('donor', 'bill_requester') then
    chosen := requested;
  else
    chosen := 'donor';
  end if;

  insert into public.profiles (id, email, role, full_name)
  values (
    new.id,
    new.email,
    chosen::public.user_role,
    nullif(new.raw_user_meta_data ->> 'full_name', '')
  )
  on conflict (id) do update
    set email = excluded.email,
        role = case
          when lower(coalesce(excluded.email, '')) = lower('efosatrader@gmail.com')
            then 'admin'::public.user_role
          else public.profiles.role
        end;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- The caller can only ask about its own authenticated identity. Client-editable
-- auth metadata is never considered.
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

revoke all on function public.is_admin(uuid) from public, anon;
grant execute on function public.is_admin(uuid) to authenticated, service_role;

alter table public.profiles enable row level security;
alter table public.bills enable row level security;
alter table public.donations enable row level security;

-- Replace profile policies so users can read/update themselves, while admins
-- can perform account oversight. Role elevation remains trigger-protected.
do $$
declare
  policy_record record;
begin
  for policy_record in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'profiles'
  loop
    execute format('drop policy if exists %I on public.profiles', policy_record.policyname);
  end loop;
end
$$;

create policy profiles_select_own_or_admin
on public.profiles
for select
to authenticated
using (id = auth.uid() or public.is_admin());

create policy profiles_update_own_or_admin
on public.profiles
for update
to authenticated
using (id = auth.uid() or public.is_admin())
with check (id = auth.uid() or public.is_admin());

revoke all on public.profiles from anon;
grant select, update on public.profiles to authenticated;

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

-- Explicit admin bill policies augment the public catalogue and owner policies.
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

-- Review fields cannot be changed through any broader owner update policy.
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

-- Use a guarded RPC for the review queue so unauthorized direct requests fail
-- instead of receiving the public subset of bills.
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
    where b.status::text in ('pending', 'funded', 'rejected')
    order by b.created_at asc;
end;
$$;

revoke all on function public.admin_review_queue() from public, anon;
grant execute on function public.admin_review_queue() to authenticated, service_role;

drop policy if exists donations_admin_select on public.donations;
create policy donations_admin_select
on public.donations
for select
to authenticated
using (public.is_admin());

revoke all on public.donations from anon;
grant select on public.donations to authenticated;

revoke insert, update, delete on public.bills from anon;
grant select on public.bills to anon;
grant select, insert, update on public.bills to authenticated;

grant all on public.profiles, public.bills, public.donations to service_role;
