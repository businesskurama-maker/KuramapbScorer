-- Pending: migration "dk_rank_slots_consent" (waiting for approval in the Supabase connector).
-- Ranked scoreboard games: each player scans the QR of their own spot (P1..P4) and must agree that the game is recorded.
alter table public.dk_op_players add column if not exists slot smallint check (slot between 1 and 4);
alter table public.dk_op_players add column if not exists agreed_at timestamptz;
create unique index if not exists dk_op_players_slot on public.dk_op_players(session_id, slot) where slot is not null;

drop function if exists public.dk_op_join(text);
create or replace function public.dk_op_join(p_code text, p_slot int default null, p_agree boolean default false) returns json
language plpgsql security definer set search_path = public as $$
declare s public.dk_op_sessions; other uuid;
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  if not exists (select 1 from public.dk_members where id = auth.uid()) then raise exception 'NOT_MEMBER'; end if;
  if not coalesce(p_agree, false) then raise exception 'CONSENT_REQUIRED'; end if;
  select * into s from public.dk_op_sessions where code = upper(p_code);
  if not found or s.expires_at <= now() then raise exception 'NO_SESSION'; end if;
  if s.status <> 'open' then raise exception 'SESSION_DONE'; end if;
  if p_slot is not null then
    if s.kind <> 'match' or p_slot not between 1 and 4 or (s.mode = 'S' and p_slot in (2, 4)) then raise exception 'BAD_SLOT'; end if;
    select member_id into other from public.dk_op_players where session_id = s.id and slot = p_slot;
    if other is not null and other <> auth.uid() then raise exception 'SLOT_TAKEN'; end if;
  end if;
  if (select count(*) from public.dk_op_players where session_id = s.id) >= 120 then raise exception 'FULL'; end if;
  insert into public.dk_op_players(session_id, member_id, slot, agreed_at) values (s.id, auth.uid(), p_slot, now())
  on conflict (session_id, member_id) do update set slot = coalesce(excluded.slot, public.dk_op_players.slot), agreed_at = now();
  return public.dk_op_peek(p_code);
end $$;
revoke execute on function public.dk_op_join(text, int, boolean) from public, anon;
grant execute on function public.dk_op_join(text, int, boolean) to authenticated;

-- the host can free a spot (wrong player scanned)
create or replace function public.dk_op_unslot(p_id uuid, p_secret text, p_slot int) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare s public.dk_op_sessions;
begin
  s := public._dk_op(p_id, p_secret);
  delete from public.dk_op_players where session_id = s.id and slot = p_slot and member_id is distinct from s.host;
  update public.dk_op_players set slot = null where session_id = s.id and slot = p_slot;
end $$;
grant execute on function public.dk_op_unslot(uuid, text, int) to anon, authenticated;

create or replace function public.dk_op_peek(p_code text) returns json
language sql security definer set search_path = public stable as $$
  select json_build_object('id', s.id, 'kind', s.kind, 'name', s.name, 'mode', s.mode, 'status', s.status,
    'host', (select json_build_object('id', m.id, 'name', m.name, 'handle', m.handle) from public.dk_members m where m.id = s.host),
    'joined', exists (select 1 from public.dk_op_players p where p.session_id = s.id and p.member_id = auth.uid()),
    'slots', coalesce((select json_agg(p.slot) from public.dk_op_players p where p.session_id = s.id and p.slot is not null), '[]'::json))
  from public.dk_op_sessions s where s.code = upper(p_code) and s.expires_at > now();
$$;

create or replace function public.dk_op_state(p_id uuid, p_secret text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare s public.dk_op_sessions;
begin
  s := public._dk_op(p_id, p_secret);
  return json_build_object('code', s.code, 'status', s.status,
    'host', (select json_build_object('id', m.id, 'name', m.name, 'handle', m.handle) from public.dk_members m where m.id = s.host),
    'players', coalesce((select json_agg(json_build_object('id', m.id, 'name', m.name, 'handle', m.handle, 'avatar', m.avatar_url, 'slot', p.slot,
        'rs', (select r.rating from public.dk_ratings r where r.member_id = m.id and r.kind = 'S'),
        'rd', (select r.rating from public.dk_ratings r where r.member_id = m.id and r.kind = 'D')) order by p.joined_at)
      from public.dk_op_players p join public.dk_members m on m.id = p.member_id where p.session_id = s.id), '[]'::json));
end $$;

-- a match session no longer adds the host as a player automatically (the host may only be the scorer)
create or replace function public.dk_op_create(p_kind text, p_name text, p_mode text, p_secret text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare c text; i int := 0; me uuid := auth.uid(); s public.dk_op_sessions; alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  if p_kind not in ('open','match') then raise exception 'BAD_KIND'; end if;
  if p_kind = 'match' and (me is null or not exists (select 1 from public.dk_members where id = me)) then raise exception 'NOT_MEMBER'; end if;
  if p_secret is not null and length(p_secret) < 20 then raise exception 'BAD_SECRET'; end if;
  if (select count(*) from public.dk_op_sessions where created_at > now() - interval '1 minute') > 60 then raise exception 'RATE_LIMIT'; end if;
  if me is not null and not exists (select 1 from public.dk_members where id = me) then me := null; end if;
  loop
    c := ''; for k in 1..6 loop c := c || substr(alphabet, 1 + floor(random() * 32)::int, 1); end loop;
    exit when not exists (select 1 from public.dk_op_sessions where code = c);
    i := i + 1; if i > 20 then raise exception 'NO_CODE'; end if;
  end loop;
  insert into public.dk_op_sessions(code, kind, mode, name, host, secret_hash)
  values (c, p_kind, case when p_mode = 'S' then 'S' else 'D' end, left(coalesce(p_name, ''), 60), me,
          case when p_secret is null then null else encode(digest(p_secret, 'sha256'), 'hex') end)
  returning * into s;
  if me is not null and p_kind = 'open' then insert into public.dk_op_players(session_id, member_id, agreed_at) values (s.id, me, now()) on conflict do nothing; end if;
  return json_build_object('id', s.id, 'code', s.code, 'host', s.host);
end $$;
