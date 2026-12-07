-- Coach Booking v2: chat between trainees and coaches, push alerts to coaches, ₱88 plan by QR Ph or PayPal.

-- ---------- PayPal for the ₱88 plan ----------
-- Coach payment ids come from the same sequence as court-booking payments, so the PayPal tag DK-<id>
-- always points at exactly one payment in one table.
alter table public.dk_coach_passes alter column id drop identity if exists;
alter table public.dk_coach_passes alter column id set default nextval('public.dk_venue_payments_id_seq');
alter table public.dk_coach_passes add column if not exists method text not null default 'qr';
alter table public.dk_coach_passes add column if not exists paypal_capture text unique;
alter table public.dk_coach_passes add column if not exists notified_at timestamptz;
alter table public.dk_coach_passes alter column reference drop not null;
alter table public.dk_coach_passes drop constraint if exists dk_coach_passes_status_check;
alter table public.dk_coach_passes add constraint dk_coach_passes_status_check check (status in ('checkout','pending','approved','rejected'));
alter table public.dk_coach_passes drop constraint if exists dk_coach_passes_method_check;
alter table public.dk_coach_passes add constraint dk_coach_passes_method_check check (method in ('qr','paypal'));

create or replace function public._dk_coach_extend(p_coach uuid, p_months int) returns timestamptz language plpgsql security definer set search_path to 'public' as $$
declare c public.dk_coaches; base timestamptz; u timestamptz;
begin
  select * into c from public.dk_coaches where id = p_coach for update;
  -- inside the 2-day grace period the new month continues from the old paid date; after it, from today
  base := greatest(now(), coalesce(c.paid_until, now()), c.trial_until);
  if c.paid_until is not null and c.paid_until < now() and c.paid_until + interval '2 days' > now() then base := greatest(c.paid_until, c.trial_until); end if;
  u := base + make_interval(months => p_months);
  update public.dk_coaches set paid_until = u where id = p_coach;
  return u;
end $$;
revoke all on function public._dk_coach_extend(uuid, int) from public, anon, authenticated;

create or replace function public.dk_coach_pass_review(p_id bigint, p_approve boolean) returns void language plpgsql security definer set search_path to 'public' as $$
declare p public.dk_coach_passes;
begin
  if not public.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  select * into p from public.dk_coach_passes where id = p_id for update; if not found or p.status <> 'pending' then raise exception 'NOT_FOUND'; end if;
  update public.dk_coach_passes set status = case when p_approve then 'approved' else 'rejected' end, reviewed_at = now() where id = p.id;
  if p_approve then perform public._dk_coach_extend(p.coach_id, p.months); end if;
end $$;
grant execute on function public.dk_coach_pass_review(bigint, boolean) to authenticated;

create or replace function public.dk_coach_checkout(p_months int) returns json language plpgsql security definer set search_path to 'public' as $$
declare c public.dk_coaches; new_id bigint;
begin
  select * into c from public.dk_coaches where owner = auth.uid(); if not found then raise exception 'NO_COACH'; end if;
  if p_months not in (1, 3, 6, 12) then raise exception 'BAD_MONTHS'; end if;
  if exists (select 1 from public.dk_coach_passes where coach_id = c.id and status = 'pending') then raise exception 'PENDING_EXISTS'; end if;
  delete from public.dk_coach_passes where coach_id = c.id and status = 'checkout' and created_at < now() - interval '2 hours';
  insert into public.dk_coach_passes (coach_id, months, amount, reference, method, status) values (c.id, p_months, 88 * p_months, null, 'paypal', 'checkout') returning id into new_id;
  return json_build_object('id', new_id, 'amount', 88 * p_months, 'months', p_months);
end $$;
grant execute on function public.dk_coach_checkout(int) to authenticated;

-- called only by the coach-paypal edge function (service role) after PayPal confirmed the capture
create or replace function public.dk_coach_paypal_confirm(p_id bigint, p_capture text, p_amount numeric) returns json language plpgsql security definer set search_path to 'public' as $$
declare p public.dk_coach_passes; u timestamptz;
begin
  select * into p from public.dk_coach_passes where id = p_id for update;
  if not found then raise exception 'NO_PAYMENT'; end if;
  if p.status = 'approved' and p.paypal_capture = p_capture then return json_build_object('ok', true, 'already', true); end if;
  if p.status <> 'checkout' then raise exception 'NOT_CHECKOUT'; end if;
  if p_amount <> p.amount then raise exception 'WRONG_AMOUNT'; end if;
  update public.dk_coach_passes set status = 'approved', paypal_capture = p_capture, reference = 'PayPal ' || p_capture, reviewed_at = now() where id = p_id;
  u := public._dk_coach_extend(p.coach_id, p.months);
  return json_build_object('ok', true, 'paid_until', u);
end $$;
revoke all on function public.dk_coach_paypal_confirm(bigint, text, numeric) from public, anon, authenticated;

-- ---------- chat: trainees (members or guests) ask the coach ----------
create table if not exists public.dk_coach_threads (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.dk_coaches(id) on delete cascade,
  member_id uuid,
  token uuid not null unique default gen_random_uuid(),
  name text not null, phone text,
  last_at timestamptz not null default now(), last_body text,
  coach_unread int not null default 0, trainee_unread int not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists dk_coach_threads_member on public.dk_coach_threads (coach_id, member_id) where member_id is not null;
create index if not exists dk_coach_threads_coach on public.dk_coach_threads (coach_id, last_at desc);
alter table public.dk_coach_threads enable row level security;
drop policy if exists coacht_read on public.dk_coach_threads;
create policy coacht_read on public.dk_coach_threads for select to authenticated using (public._dk_coach_mine(coach_id) or member_id = auth.uid());
grant select on public.dk_coach_threads to authenticated;

create table if not exists public.dk_coach_msgs (
  id bigint generated always as identity primary key,
  thread_id uuid not null references public.dk_coach_threads(id) on delete cascade,
  coach_id uuid not null references public.dk_coaches(id) on delete cascade,
  from_coach boolean not null,
  body text not null check (length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  notified boolean not null default false
);
create index if not exists dk_coach_msgs_thread on public.dk_coach_msgs (thread_id, id);
alter table public.dk_coach_msgs enable row level security;
drop policy if exists coachm_read on public.dk_coach_msgs;
create policy coachm_read on public.dk_coach_msgs for select to authenticated using (public._dk_coach_mine(coach_id) or exists (select 1 from public.dk_coach_threads t where t.id = thread_id and t.member_id = auth.uid()));
grant select on public.dk_coach_msgs to authenticated;
do $$ begin
  begin alter publication supabase_realtime add table public.dk_coach_msgs; exception when others then null; end;
  begin alter publication supabase_realtime add table public.dk_coach_bookings; exception when others then null; end;
end $$;

-- find the trainee's thread: signed-in member → their own thread; guest → by token
create or replace function public._dk_coach_thread(p_coach uuid, p_token uuid) returns public.dk_coach_threads language plpgsql stable security definer set search_path to 'public' as $$
declare t public.dk_coach_threads;
begin
  if p_token is not null then select * into t from public.dk_coach_threads where token = p_token and coach_id = p_coach; if found then return t; end if; end if;
  if auth.uid() is not null then select * into t from public.dk_coach_threads where coach_id = p_coach and member_id = auth.uid(); if found then return t; end if; end if;
  return null;
end $$;
revoke all on function public._dk_coach_thread(uuid, uuid) from public, anon, authenticated;

-- trainee: read the conversation (marks coach replies as read)
create or replace function public.dk_coach_chat_get(p_coach uuid, p_token uuid default null) returns json language plpgsql security definer set search_path to 'public' as $$
declare t public.dk_coach_threads;
begin
  t := public._dk_coach_thread(p_coach, p_token);
  if t.id is null then return json_build_object('thread', null, 'msgs', '[]'::json); end if;
  if t.trainee_unread > 0 then update public.dk_coach_threads set trainee_unread = 0 where id = t.id; end if;
  return json_build_object('thread', json_build_object('id', t.id, 'token', t.token, 'name', t.name, 'unread', t.trainee_unread),
    'msgs', coalesce((select json_agg(json_build_object('id', m.id, 'mine', not m.from_coach, 'body', m.body, 'at', m.created_at) order by m.id)
      from (select * from public.dk_coach_msgs where thread_id = t.id order by id desc limit 200) m), '[]'::json));
end $$;
grant execute on function public.dk_coach_chat_get(uuid, uuid) to anon, authenticated;

-- trainee: unread replies only (cheap poll for the badge)
create or replace function public.dk_coach_chat_unread(p_coach uuid, p_token uuid default null) returns int language plpgsql stable security definer set search_path to 'public' as $$
declare t public.dk_coach_threads;
begin t := public._dk_coach_thread(p_coach, p_token); return coalesce(t.trainee_unread, 0); end $$;
grant execute on function public.dk_coach_chat_unread(uuid, uuid) to anon, authenticated;

-- trainee: send a message (first message opens the thread; guests give a name and mobile number)
create or replace function public.dk_coach_chat_send(p_coach uuid, p_token uuid, p_body text, p_name text default null, p_phone text default null) returns json language plpgsql security definer set search_path to 'public' as $$
declare t public.dk_coach_threads; c public.dk_coaches; b text := btrim(coalesce(p_body, '')); nm text := btrim(coalesce(p_name, '')); uid uuid := auth.uid();
begin
  if b = '' then raise exception 'EMPTY'; end if;
  select * into c from public.dk_coaches where id = p_coach; if not found then raise exception 'NO_COACH'; end if;
  if uid is not null and c.owner = uid then raise exception 'OWN_PAGE'; end if;
  t := public._dk_coach_thread(p_coach, p_token);
  if t.id is null then
    if nm = '' and uid is not null then select name into nm from public.dk_members where id = uid; end if;
    if nm is null or nm = '' then raise exception 'NEED_NAME'; end if;
    if uid is null and nullif(btrim(coalesce(p_phone, '')), '') is null then raise exception 'NEED_PHONE'; end if;
    if (select count(*) from public.dk_coach_threads where coach_id = p_coach and member_id is null and created_at > now() - interval '10 minutes') >= 15 then raise exception 'RATE_LIMIT'; end if;
    insert into public.dk_coach_threads (coach_id, member_id, name, phone) values (p_coach, uid, left(nm, 60), left(p_phone, 30)) returning * into t;
  end if;
  if (select count(*) from public.dk_coach_msgs where thread_id = t.id and not from_coach and created_at > now() - interval '1 minute') >= 8 then raise exception 'RATE_LIMIT'; end if;
  insert into public.dk_coach_msgs (thread_id, coach_id, from_coach, body) values (t.id, p_coach, false, left(b, 1000));
  update public.dk_coach_threads set last_at = now(), last_body = left(b, 140), coach_unread = coach_unread + 1 where id = t.id;
  return json_build_object('thread', t.id, 'token', t.token);
end $$;
grant execute on function public.dk_coach_chat_send(uuid, uuid, text, text, text) to anon, authenticated;

-- coach: reply / mark read
create or replace function public.dk_coach_chat_reply(p_thread uuid, p_body text) returns void language plpgsql security definer set search_path to 'public' as $$
declare t public.dk_coach_threads; b text := btrim(coalesce(p_body, ''));
begin
  select * into t from public.dk_coach_threads where id = p_thread; if not found or not public._dk_coach_mine(t.coach_id) then raise exception 'NOT_ALLOWED'; end if;
  if b = '' then raise exception 'EMPTY'; end if;
  insert into public.dk_coach_msgs (thread_id, coach_id, from_coach, body) values (t.id, t.coach_id, true, left(b, 1000));
  update public.dk_coach_threads set last_at = now(), last_body = left(b, 140), trainee_unread = trainee_unread + 1, coach_unread = 0 where id = t.id;
end $$;
grant execute on function public.dk_coach_chat_reply(uuid, text) to authenticated;

create or replace function public.dk_coach_chat_seen(p_thread uuid) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  update public.dk_coach_threads set coach_unread = 0 where id = p_thread and public._dk_coach_mine(coach_id);
end $$;
grant execute on function public.dk_coach_chat_seen(uuid) to authenticated;

-- ---------- push alerts to the coach's phones ----------
create table if not exists public.dk_coach_push (
  id bigint generated always as identity primary key,
  coach_id uuid not null references public.dk_coaches(id) on delete cascade,
  member_id uuid,
  endpoint text not null unique, p256dh text not null, auth text not null,
  created_at timestamptz not null default now()
);
alter table public.dk_coach_push enable row level security;

create or replace function public.dk_coach_push_save(p_endpoint text, p_p256dh text, p_auth text) returns void language plpgsql security definer set search_path to 'public' as $$
declare c uuid;
begin
  select id into c from public.dk_coaches where owner = auth.uid(); if c is null then raise exception 'NO_COACH'; end if;
  insert into public.dk_coach_push (coach_id, member_id, endpoint, p256dh, auth) values (c, auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set coach_id = excluded.coach_id, member_id = excluded.member_id, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;
grant execute on function public.dk_coach_push_save(text, text, text) to authenticated;

create or replace function public.dk_coach_push_on(p_endpoint text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.dk_coach_push p join public.dk_coaches c on c.id = p.coach_id where p.endpoint = p_endpoint and c.owner = auth.uid())
$$;
grant execute on function public.dk_coach_push_on(text) to authenticated;

alter table public.dk_coach_bookings add column if not exists notified_status text;

create or replace function public.dk_notify_coach() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare k text; v text;
begin
  if tg_table_name = 'dk_coach_bookings' then
    if tg_op <> 'INSERT' and not (old.status is distinct from new.status and new.status = 'cancelled') then return new; end if;
    k := 'coachbooking'; v := new.id::text;
  elsif tg_table_name = 'dk_coach_msgs' then
    if new.from_coach then return new; end if; k := 'coachmsg'; v := new.id::text;
  elsif tg_table_name = 'dk_coach_passes' then
    if new.status <> 'pending' then return new; end if; k := 'coachpass'; v := new.id::text;
  elsif tg_table_name = 'dk_coaches' then
    if new.verify_requested_at is null or new.verify_requested_at is not distinct from old.verify_requested_at then return new; end if; k := 'coachverify'; v := new.id::text;
  end if;
  perform net.http_post(url := 'https://wwyebsroqypdkeqtiylv.supabase.co/functions/v1/venue-alert', body := jsonb_build_object(k, v), headers := jsonb_build_object('Content-Type', 'application/json'));
  return new;
exception when others then return new;
end $$;
drop trigger if exists dk_coach_booking_notify on public.dk_coach_bookings;
create trigger dk_coach_booking_notify after insert or update of status on public.dk_coach_bookings for each row execute function public.dk_notify_coach();
drop trigger if exists dk_coach_msg_notify on public.dk_coach_msgs;
create trigger dk_coach_msg_notify after insert on public.dk_coach_msgs for each row execute function public.dk_notify_coach();
drop trigger if exists dk_coach_pass_notify on public.dk_coach_passes;
create trigger dk_coach_pass_notify after insert on public.dk_coach_passes for each row execute function public.dk_notify_coach();
drop trigger if exists dk_coach_verify_notify on public.dk_coaches;
create trigger dk_coach_verify_notify after update of verify_requested_at on public.dk_coaches for each row execute function public.dk_notify_coach();

-- the coach page also lists the trainee's unread replies
create or replace function public.dk_coach_inbox_count() returns int language sql stable security definer set search_path to 'public' as $$
  select coalesce(sum(t.coach_unread), 0)::int from public.dk_coach_threads t join public.dk_coaches c on c.id = t.coach_id where c.owner = auth.uid()
$$;
grant execute on function public.dk_coach_inbox_count() to authenticated;
