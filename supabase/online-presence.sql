-- Who is using the app right now: each signed-in page sends a heartbeat (about once a minute).
create table if not exists public.dk_presence (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_seen timestamptz not null default now(),
  app text not null default '',
  device text not null default 'desktop'
);
alter table public.dk_presence enable row level security;

create or replace function public.dk_presence_ping(p_app text, p_device text)
returns void language plpgsql security definer set search_path to 'public'
as $$
begin
  if auth.uid() is null then return; end if;
  insert into public.dk_presence(user_id, last_seen, app, device)
  values (auth.uid(), now(), left(coalesce(p_app, ''), 30), case when p_device in ('phone','tablet','desktop') then p_device else 'desktop' end)
  on conflict (user_id) do update set last_seen = excluded.last_seen, app = excluded.app, device = excluded.device;
end $$;

create or replace function public.admin_online_users()
returns table(uid uuid, name text, mail text, app_name text, device_type text, seen_at timestamptz)
language plpgsql security definer set search_path to 'public'
as $$
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;
  return query
    select p.user_id, pr.full_name, pr.email, p.app, p.device, p.last_seen
    from public.dk_presence p join public.profiles pr on pr.id = p.user_id
    where p.last_seen > now() - interval '3 minutes'
    order by p.last_seen desc;
end $$;
