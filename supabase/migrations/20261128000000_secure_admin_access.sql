-- Database-authorized admin access.
-- public.profiles.role is the sole authority; auth metadata is never trusted.

-- Ensure the designated existing auth account has a profile, synchronize its
-- e-mail, and promote only that account. These operations are idempotent.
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

update public.profiles p
set role = 'admin'::public.user_role
from auth.users u
where p.id = u.id
  and lower(u.email) = lower('efosatrader@gmail.com')
  and p.role::text is distinct from 'admin';

-- Only the current authenticated caller can be checked. The role is read from
-- public.profiles, not user-controlled auth metadata.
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

alter table public.profiles enable row level security;
alter table public.bills enable row level security;
alter table public.donations enable row level security;

-- Profile role records are private to their owner and database-authorized
-- admins. Remove older permissive policies before installing the final rules.
do $$
declare
  policy_record record;
begin
  for policy_record in
    select policyname
    from pg_policies
    where schemaname = 'public' and tablename = 'profiles'
  loop
    execute format(
      'drop policy if exists %I on public.profiles',
      policy_record.policyname
    );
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

-- A non-admin cannot elevate their role even through an otherwise valid own
-- profile update. Trusted service-role operations have no auth.uid().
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

-- Existing public catalogue and owner policies continue to support normal app
-- use. These explicit policies grant admins access to every review row.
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

-- Review fields remain admin-only even if an owner policy permits updates to
-- ordinary bill fields.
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

-- The admin queue fails with a permission error for a non-admin rather than
-- returning an empty or partially public result.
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

-- Donation oversight is likewise available only through the stored role.
drop policy if exists donations_admin_select on public.donations;
create policy donations_admin_select
on public.donations
for select
to authenticated
using (public.is_admin());

revoke all on public.donations from anon;
grant select on public.donations to authenticated;

grant select on public.bills to anon;
grant select, insert, update on public.bills to authenticated;
revoke insert, update, delete on public.bills from anon;

grant all on public.profiles, public.bills, public.donations to service_role;
