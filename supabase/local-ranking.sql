-- Pending: migration "dk_local_ranking" (needs approval in the Supabase connector).
-- DinkyKong local ranking: open play / scoreboard sessions that members join by QR, Elo ratings for singles and doubles.
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.dk_ratings (
  member_id uuid not null references public.dk_members(id) on delete cascade,
  kind char(1) not null check (kind in ('S','D')),
  rating int not null default 1000,
  wins int not null default 0,
  losses int not null default 0,
  games int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (member_id, kind)
);
alter table public.dk_ratings enable row level security;
drop policy if exists dk_ratings_read on public.dk_ratings;
create policy dk_ratings_read on public.dk_ratings for select to anon, authenticated using (true);
revoke insert, update, delete on public.dk_ratings from anon, authenticated;
grant select on public.dk_ratings to anon, authenticated;
create index if not exists dk_ratings_rank on public.dk_ratings(kind, rating desc) where games > 0;

create table if not exists public.dk_op_sessions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  kind text not null check (kind in ('open','match')),
  mode char(1) not null default 'D' check (mode in ('S','D')),
  name text not null default '' check (length(name) <= 60),
  host uuid references public.dk_members(id) on delete set null,
  secret_hash text,
  status text not null default 'open' check (status in ('open','done')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '16 hours'
);
create table if not exists public.dk_op_players (
  session_id uuid not null references public.dk_op_sessions(id) on delete cascade,
  member_id uuid not null references public.dk_members(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (session_id, member_id)
);
create table if not exists public.dk_rank_matches (
  id bigserial primary key,
  session_id uuid not null references public.dk_op_sessions(id) on delete cascade,
  ext text not null check (length(ext) <= 80),
  kind char(1) not null check (kind in ('S','D')),
  a uuid[] not null default '{}', b uuid[] not null default '{}',
  winner smallint not null check (winner in (0,1)),
  score_a smallint, score_b smallint,
  deltas jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (session_id, ext)
);
alter table public.dk_op_sessions enable row level security;
alter table public.dk_op_players enable row level security;
alter table public.dk_rank_matches enable row level security;
revoke all on public.dk_op_sessions, public.dk_op_players, public.dk_rank_matches from anon, authenticated;
-- members can see their own ranked games
drop policy if exists dk_rank_matches_own on public.dk_rank_matches;
create policy dk_rank_matches_own on public.dk_rank_matches for select to authenticated using (auth.uid() = any(a) or auth.uid() = any(b));
grant select on public.dk_rank_matches to authenticated;

-- session access: by host secret (a laptop running Open Play) or as the signed-in host
create or replace function public._dk_op(p_id uuid, p_secret text) returns public.dk_op_sessions
language plpgsql security definer set search_path = public, extensions as $$
declare s public.dk_op_sessions;
begin
  select * into s from public.dk_op_sessions where id = p_id;
  if not found then raise exception 'NO_SESSION'; end if;
  if not ((p_secret is not null and s.secret_hash = encode(digest(p_secret, 'sha256'), 'hex')) or (auth.uid() is not null and s.host = auth.uid())) then
    raise exception 'NOT_HOST';
  end if;
  return s;
end $$;
revoke execute on function public._dk_op(uuid, text) from public, anon, authenticated;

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
  return json_build_object('id', s.id, 'code', s.code, 'host', s.host);
end $$;

create or replace function public.dk_op_rename(p_id uuid, p_secret text, p_name text, p_mode text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare s public.dk_op_sessions;
begin
  s := public._dk_op(p_id, p_secret);
  update public.dk_op_sessions set name = left(coalesce(p_name, ''), 60), mode = case when p_mode = 'S' then 'S' else 'D' end where id = s.id;
end $$;

-- what a member sees after scanning a code
create or replace function public.dk_op_peek(p_code text) returns json
language sql security definer set search_path = public stable as $$
  select json_build_object('id', s.id, 'kind', s.kind, 'name', s.name, 'mode', s.mode, 'status', s.status,
    'host', (select json_build_object('id', m.id, 'name', m.name, 'handle', m.handle) from public.dk_members m where m.id = s.host),
    'joined', exists (select 1 from public.dk_op_players p where p.session_id = s.id and p.member_id = auth.uid()))
  from public.dk_op_sessions s where s.code = upper(p_code) and s.expires_at > now();
$$;

create or replace function public.dk_op_join(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare s public.dk_op_sessions;
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  if not exists (select 1 from public.dk_members where id = auth.uid()) then raise exception 'NOT_MEMBER'; end if;
  select * into s from public.dk_op_sessions where code = upper(p_code);
  if not found or s.expires_at <= now() then raise exception 'NO_SESSION'; end if;
  if s.status <> 'open' then raise exception 'SESSION_DONE'; end if;
  if (select count(*) from public.dk_op_players where session_id = s.id) >= 120 then raise exception 'FULL'; end if;
  insert into public.dk_op_players(session_id, member_id) values (s.id, auth.uid()) on conflict do nothing;
  return public.dk_op_peek(p_code);
end $$;

create or replace function public.dk_op_leave(p_code text) returns void
language sql security definer set search_path = public as $$
  delete from public.dk_op_players p using public.dk_op_sessions s
   where s.code = upper(p_code) and p.session_id = s.id and p.member_id = auth.uid();
$$;

-- a member takes the host role of a session started on a laptop that is not signed in
create or replace function public.dk_op_claim(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare s public.dk_op_sessions;
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  if not exists (select 1 from public.dk_members where id = auth.uid()) then raise exception 'NOT_MEMBER'; end if;
  select * into s from public.dk_op_sessions where code = upper(p_code) for update;
  if not found or s.expires_at <= now() then raise exception 'NO_SESSION'; end if;
  if s.status <> 'open' then raise exception 'SESSION_DONE'; end if;
  if s.host is not null and s.host <> auth.uid() then raise exception 'HAS_HOST'; end if;
  update public.dk_op_sessions set host = auth.uid() where id = s.id;
  insert into public.dk_op_players(session_id, member_id) values (s.id, auth.uid()) on conflict do nothing;
  return public.dk_op_peek(p_code);
end $$;

create or replace function public.dk_op_state(p_id uuid, p_secret text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare s public.dk_op_sessions;
begin
  s := public._dk_op(p_id, p_secret);
  return json_build_object('code', s.code, 'status', s.status,
    'host', (select json_build_object('id', m.id, 'name', m.name, 'handle', m.handle) from public.dk_members m where m.id = s.host),
    'players', coalesce((select json_agg(json_build_object('id', m.id, 'name', m.name, 'handle', m.handle, 'avatar', m.avatar_url,
        'rs', (select r.rating from public.dk_ratings r where r.member_id = m.id and r.kind = 'S'),
        'rd', (select r.rating from public.dk_ratings r where r.member_id = m.id and r.kind = 'D')) order by p.joined_at)
      from public.dk_op_players p join public.dk_members m on m.id = p.member_id where p.session_id = s.id), '[]'::json));
end $$;

create or replace function public.dk_op_remove(p_id uuid, p_secret text, p_member uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare s public.dk_op_sessions;
begin
  s := public._dk_op(p_id, p_secret);
  delete from public.dk_op_players where session_id = s.id and member_id = p_member;
end $$;

-- record one finished game: Elo (K 32), guests count as an unrated 1000; only members who joined the session get a record
create or replace function public.dk_op_record(p_id uuid, p_secret text, p_ext text, p_kind text, p_a uuid[], p_b uuid[], p_winner int, p_sa int, p_sb int)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare s public.dk_op_sessions; k char(1) := case when p_kind = 'S' then 'S' else 'D' end; size int; ra numeric; rb numeric;
  ea numeric; d_a int; d_b int; deltas jsonb := '{}'; u uuid; a uuid[]; b uuid[];
begin
  s := public._dk_op(p_id, p_secret);
  if s.host is null then raise exception 'NO_HOST'; end if;
  if s.status <> 'open' then raise exception 'SESSION_DONE'; end if;
  if p_winner not in (0, 1) then raise exception 'BAD_WINNER'; end if;
  if exists (select 1 from public.dk_rank_matches where session_id = s.id and ext = p_ext) then return json_build_object('dup', true); end if;
  if (select count(*) from public.dk_rank_matches where session_id = s.id) >= 300 then raise exception 'TOO_MANY'; end if;
  size := case when k = 'S' then 1 else 2 end;
  select coalesce(array_agg(distinct x), '{}') into a from unnest(coalesce(p_a, '{}')) x where exists (select 1 from public.dk_op_players p where p.session_id = s.id and p.member_id = x);
  select coalesce(array_agg(distinct x), '{}') into b from unnest(coalesce(p_b, '{}')) x where exists (select 1 from public.dk_op_players p where p.session_id = s.id and p.member_id = x) and not (x = any(a));
  if cardinality(a) > size or cardinality(b) > size then raise exception 'BAD_TEAMS'; end if;
  if cardinality(a) + cardinality(b) = 0 then return json_build_object('skipped', true); end if;
  for u in select unnest(a || b) loop insert into public.dk_ratings(member_id, kind) values (u, k) on conflict do nothing; end loop;
  select (coalesce(sum(rating), 0) + 1000 * (size - cardinality(a)))::numeric / size into ra from public.dk_ratings where kind = k and member_id = any(a);
  select (coalesce(sum(rating), 0) + 1000 * (size - cardinality(b)))::numeric / size into rb from public.dk_ratings where kind = k and member_id = any(b);
  ea := 1 / (1 + power(10, (rb - ra) / 400));
  d_a := round(32 * ((case when p_winner = 0 then 1 else 0 end) - ea));
  d_b := -d_a;
  update public.dk_ratings set rating = rating + d_a, games = games + 1, wins = wins + (p_winner = 0)::int, losses = losses + (p_winner = 1)::int, updated_at = now() where kind = k and member_id = any(a);
  update public.dk_ratings set rating = rating + d_b, games = games + 1, wins = wins + (p_winner = 1)::int, losses = losses + (p_winner = 0)::int, updated_at = now() where kind = k and member_id = any(b);
  for u in select unnest(a) loop deltas := deltas || jsonb_build_object(u::text, d_a); end loop;
  for u in select unnest(b) loop deltas := deltas || jsonb_build_object(u::text, d_b); end loop;
  insert into public.dk_rank_matches(session_id, ext, kind, a, b, winner, score_a, score_b, deltas)
  values (s.id, left(p_ext, 80), k, a, b, p_winner, p_sa, p_sb, deltas);
  return json_build_object('delta_a', d_a, 'delta_b', d_b, 'a', a, 'b', b);
end $$;

-- take back a ranked game (undo on the host device), within 30 minutes
create or replace function public.dk_op_unrecord(p_id uuid, p_secret text, p_ext text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare s public.dk_op_sessions; m public.dk_rank_matches; u uuid; won boolean;
begin
  s := public._dk_op(p_id, p_secret);
  select * into m from public.dk_rank_matches where session_id = s.id and ext = p_ext;
  if not found or m.created_at < now() - interval '30 minutes' then return; end if;
  for u in select unnest(m.a || m.b) loop
    won := (u = any(m.a) and m.winner = 0) or (u = any(m.b) and m.winner = 1);
    update public.dk_ratings set rating = rating - coalesce((m.deltas ->> u::text)::int, 0), games = greatest(0, games - 1),
      wins = greatest(0, wins - won::int), losses = greatest(0, losses - (not won)::int), updated_at = now()
     where member_id = u and kind = m.kind;
  end loop;
  delete from public.dk_rank_matches where id = m.id;
end $$;

create or replace function public.dk_op_end(p_id uuid, p_secret text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare s public.dk_op_sessions;
begin
  s := public._dk_op(p_id, p_secret);
  update public.dk_op_sessions set status = 'done' where id = s.id;
end $$;

-- leaderboard position of one member (1 = best); null when unranked
create or replace function public.dk_rank_of(p_member uuid, p_kind text) returns int
language sql security definer set search_path = public stable as $$
  select case when r.games > 0 then (select count(*)::int + 1 from public.dk_ratings o where o.kind = r.kind and o.games > 0 and o.rating > r.rating) end
  from public.dk_ratings r where r.member_id = p_member and r.kind = case when p_kind = 'S' then 'S' else 'D' end;
$$;

grant execute on function public.dk_op_create(text, text, text, text), public.dk_op_rename(uuid, text, text, text), public.dk_op_peek(text),
  public.dk_op_state(uuid, text), public.dk_op_remove(uuid, text, uuid), public.dk_op_record(uuid, text, text, text, uuid[], uuid[], int, int, int),
  public.dk_op_unrecord(uuid, text, text), public.dk_op_end(uuid, text), public.dk_rank_of(uuid, text) to anon, authenticated;
grant execute on function public.dk_op_join(text), public.dk_op_leave(text), public.dk_op_claim(text) to authenticated;
revoke execute on function public.dk_op_join(text), public.dk_op_leave(text), public.dk_op_claim(text) from anon;
