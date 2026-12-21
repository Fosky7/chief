-- Phones that may receive notifications from the backend, one row per phone.
create table if not exists public.push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique,
  provider text not null check (provider in ('apns', 'fcm')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists push_devices_user_id_idx on public.push_devices (user_id);

alter table public.push_devices enable row level security;
revoke all on public.push_devices from anon, authenticated;
grant select, delete on public.push_devices to authenticated;
grant all on public.push_devices to service_role;

drop policy if exists "People see their own phones" on public.push_devices;
create policy "People see their own phones" on public.push_devices
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "People remove their own phones" on public.push_devices;
create policy "People remove their own phones" on public.push_devices
  for delete to authenticated using (user_id = auth.uid());

-- A phone belongs to whoever is signed in on it now.
create or replace function public.register_push_device(p_token text, p_provider text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_provider not in ('apns', 'fcm') or length(p_token) < 20 or length(p_token) > 4096 then
    raise exception 'Invalid phone address';
  end if;
  insert into public.push_devices (user_id, token, provider)
  values (auth.uid(), p_token, p_provider)
  on conflict (token) do update set user_id = excluded.user_id, provider = excluded.provider, updated_at = now();
end $$;
revoke all on function public.register_push_device(text, text) from public, anon;
grant execute on function public.register_push_device(text, text) to authenticated;
