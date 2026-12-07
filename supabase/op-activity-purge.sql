-- Open Play: organizer activity log, players' history kept, auto-delete finished sessions after 30 days
create table if not exists public.dk_op_activity (
  id bigint generated always as identity primary key,
  organizer uuid not null, event_id uuid, event_title text, actor uuid,
  action text not null, detail jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create index if not exists dk_op_activity_org on public.dk_op_activity (organizer, created_at desc);
alter table public.dk_op_activity enable row level security;
drop policy if exists opa_read on public.dk_op_activity;
create policy opa_read on public.dk_op_activity for select to authenticated using (organizer = auth.uid() or public.is_admin());
revoke insert, update, delete on public.dk_op_activity from anon, authenticated;
grant select on public.dk_op_activity to authenticated;

create table if not exists public.dk_op_history (
  id bigint generated always as identity primary key,
  member_id uuid not null, organizer uuid not null, event_id uuid not null,
  event_title text, club text, venue text, starts_at timestamptz, ends_at timestamptz,
  status text, method text, paid boolean, fee numeric, registered_at timestamptz, checked_in_at timestamptz,
  archived_at timestamptz not null default now()
);
create index if not exists dk_op_history_member on public.dk_op_history (member_id, starts_at desc);
alter table public.dk_op_history enable row level security;
drop policy if exists oph_read on public.dk_op_history;
create policy oph_read on public.dk_op_history for select to authenticated using (member_id = auth.uid() or organizer = auth.uid() or public.is_admin());
revoke insert, update, delete on public.dk_op_history from anon, authenticated;
grant select on public.dk_op_history to authenticated;

create table if not exists public.dk_op_event_archive (
  event_id uuid primary key, organizer uuid not null,
  title text, club text, venue text, starts_at timestamptz, ends_at timestamptz,
  courts smallint, max_players smallint, fee numeric,
  registered int, confirmed int, checked_in int, guests int, collected numeric,
  reason text not null default 'manual', deleted_at timestamptz not null default now()
);
create index if not exists dk_op_event_archive_org on public.dk_op_event_archive (organizer, starts_at desc);
alter table public.dk_op_event_archive enable row level security;
drop policy if exists opea_read on public.dk_op_event_archive;
create policy opea_read on public.dk_op_event_archive for select to authenticated using (organizer = auth.uid() or public.is_admin());
revoke insert, update, delete on public.dk_op_event_archive from anon, authenticated;
grant select on public.dk_op_event_archive to authenticated;

create or replace function public._dk_op_log(p_org uuid, p_event uuid, p_title text, p_action text, p_detail jsonb)
returns void language sql security definer set search_path to 'public' as $$
  insert into public.dk_op_activity (organizer, event_id, event_title, actor, action, detail) values (p_org, p_event, p_title, auth.uid(), p_action, coalesce(p_detail, '{}'::jsonb));
$$;
revoke all on function public._dk_op_log(uuid, uuid, text, text, jsonb) from public, anon, authenticated;

create or replace function public._dk_op_events_log() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare ch text[] := '{}';
begin
  if tg_op = 'INSERT' then
    perform public._dk_op_log(new.organizer, new.id, new.title, 'event_created', jsonb_build_object('starts_at', new.starts_at, 'courts', new.courts));
    return new;
  end if;
  if new.status is distinct from old.status then
    perform public._dk_op_log(new.organizer, new.id, new.title, 'event_' || new.status, jsonb_build_object('from', old.status));
  end if;
  if new.title is distinct from old.title then ch := ch || 'title'; end if;
  if new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at then ch := ch || 'time'; end if;
  if new.courts is distinct from old.courts then ch := ch || 'courts'; end if;
  if new.max_players is distinct from old.max_players then ch := ch || 'max players'; end if;
  if new.fee is distinct from old.fee then ch := ch || 'fee'; end if;
  if new.venue is distinct from old.venue or new.address is distinct from old.address or new.lat is distinct from old.lat then ch := ch || 'venue'; end if;
  if new.club is distinct from old.club or new.logo_url is distinct from old.logo_url or new.color is distinct from old.color then ch := ch || 'branding'; end if;
  if new.pay_qr_url is distinct from old.pay_qr_url or new.pay_number is distinct from old.pay_number or new.allow_venue_pay is distinct from old.allow_venue_pay then ch := ch || 'payment'; end if;
  if new.notes is distinct from old.notes or new.skill is distinct from old.skill then ch := ch || 'details'; end if;
  if array_length(ch, 1) > 0 then
    perform public._dk_op_log(new.organizer, new.id, new.title, 'event_edited', jsonb_build_object('changed', to_jsonb(ch)));
  end if;
  return new;
end $$;
drop trigger if exists dk_op_events_log on public.dk_op_events;
create trigger dk_op_events_log after insert or update on public.dk_op_events for each row execute function public._dk_op_events_log();

create or replace function public._dk_op_events_archive() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare why text := coalesce(nullif(current_setting('dk.op_reason', true), ''), 'manual');
begin
  insert into public.dk_op_history (member_id, organizer, event_id, event_title, club, venue, starts_at, ends_at, status, method, paid, fee, registered_at, checked_in_at)
  select r.member_id, old.organizer, old.id, old.title, old.club, old.venue, old.starts_at, old.ends_at, r.status, r.method, r.paid, old.fee, r.created_at, r.checked_in_at
  from public.dk_op_regs r where r.event_id = old.id and r.member_id is not null;
  insert into public.dk_op_event_archive (event_id, organizer, title, club, venue, starts_at, ends_at, courts, max_players, fee, registered, confirmed, checked_in, guests, collected, reason)
  select old.id, old.organizer, old.title, old.club, old.venue, old.starts_at, old.ends_at, old.courts, old.max_players, old.fee,
    count(*), count(*) filter (where r.status = 'confirmed'), count(*) filter (where r.checked_in_at is not null), count(*) filter (where r.member_id is null),
    coalesce(sum(old.fee) filter (where r.paid), 0), why
  from public.dk_op_regs r where r.event_id = old.id
  on conflict (event_id) do nothing;
  insert into public.dk_op_activity (organizer, event_id, event_title, actor, action, detail)
  values (old.organizer, old.id, old.title, auth.uid(), case when why = 'auto' then 'event_auto_deleted' else 'event_deleted' end,
    jsonb_build_object('starts_at', old.starts_at, 'players', (select count(*) from public.dk_op_regs r where r.event_id = old.id)));
  return old;
end $$;
drop trigger if exists dk_op_events_archive on public.dk_op_events;
create trigger dk_op_events_archive before delete on public.dk_op_events for each row execute function public._dk_op_events_archive();

create or replace function public._dk_op_regs_log() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare e public.dk_op_events; d jsonb;
begin
  if pg_trigger_depth() > 1 and tg_op = 'DELETE' then return old; end if;
  select * into e from public.dk_op_events where id = coalesce(new.event_id, old.event_id);
  if not found then return coalesce(new, old); end if;
  if tg_op = 'INSERT' then
    d := jsonb_build_object('name', new.name, 'method', new.method, 'status', new.status, 'member', new.member_id is not null);
    perform public._dk_op_log(e.organizer, e.id, e.title, case when auth.uid() = e.organizer then 'walk_in_added' when new.status = 'waitlist' then 'player_waitlisted' else 'player_registered' end, d);
    return new;
  end if;
  if tg_op = 'DELETE' then
    perform public._dk_op_log(e.organizer, e.id, e.title, 'player_removed', jsonb_build_object('name', old.name));
    return old;
  end if;
  d := jsonb_build_object('name', new.name);
  if new.status is distinct from old.status then
    perform public._dk_op_log(e.organizer, e.id, e.title,
      case new.status when 'confirmed' then (case when old.status = 'waitlist' then 'player_promoted' else 'player_approved' end)
        when 'rejected' then 'player_rejected' when 'cancelled' then 'player_cancelled' when 'waitlist' then 'player_waitlisted' else 'player_' || new.status end,
      d || jsonb_build_object('from', old.status));
  end if;
  if new.paid is distinct from old.paid then
    perform public._dk_op_log(e.organizer, e.id, e.title, case when new.paid then 'marked_paid' else 'marked_unpaid' end, d || jsonb_build_object('ref', new.pay_ref));
  end if;
  if new.checked_in_at is distinct from old.checked_in_at then
    perform public._dk_op_log(e.organizer, e.id, e.title, case when new.checked_in_at is null then 'check_in_undone' else 'checked_in' end, d);
  end if;
  return new;
end $$;
drop trigger if exists dk_op_regs_log on public.dk_op_regs;
create trigger dk_op_regs_log after insert or update or delete on public.dk_op_regs for each row execute function public._dk_op_regs_log();

create or replace function public.dk_op_purge() returns integer language plpgsql security definer set search_path to 'public' as $$
declare n integer;
begin
  perform set_config('dk.op_reason', 'auto', true);
  delete from public.dk_op_events
  where coalesce(ends_at, starts_at + interval '6 hours') < now() - interval '30 days'
     or (status = 'cancelled' and updated_at < now() - interval '30 days');
  get diagnostics n = row_count;
  perform set_config('dk.op_reason', '', true);
  delete from public.dk_op_activity where created_at < now() - interval '365 days';
  return n;
end $$;
revoke all on function public.dk_op_purge() from public, anon, authenticated;
select cron.schedule('dk-op-event-purge', '23 3 * * *', $$select public.dk_op_purge()$$);
