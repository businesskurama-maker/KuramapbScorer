-- DinkyKong Coach Booking: coaches, classes, schedules, trainee bookings, reviews, ₱88/month billing, verification
create table if not exists public.dk_coaches (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null unique,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  name text not null check (char_length(name) between 2 and 60),
  logo_url text, color text default '#39ff14', tagline text, bio text,
  phone text, email text, fb_url text,
  certs text, years smallint, languages text, levels text,
  mechanics text,
  venue text, address text, lat double precision, lng double precision,
  pay_qr_url text, pay_name text, pay_number text, allow_court_pay boolean not null default true,
  published boolean not null default true,
  verified boolean not null default false, verified_at timestamptz,
  verify_note text, verify_images text[], verify_requested_at timestamptz,
  trial_until timestamptz not null default now() + interval '7 days',
  paid_until timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.dk_coaches enable row level security;
create policy coach_read on public.dk_coaches for select using (true);
create policy coach_add on public.dk_coaches for insert to authenticated with check (owner = auth.uid());
create policy coach_edit on public.dk_coaches for update to authenticated using (owner = auth.uid() or public.is_admin()) with check (owner = auth.uid() or public.is_admin());
create policy coach_del on public.dk_coaches for delete to authenticated using (owner = auth.uid());
grant select on public.dk_coaches to anon, authenticated;
grant insert, update, delete on public.dk_coaches to authenticated;

-- owners cannot change billing or the verified badge themselves
create or replace function public._dk_coach_guard() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' then
    if not public.is_admin() then new.verified := false; new.verified_at := null; new.paid_until := null; new.trial_until := now() + interval '7 days'; end if;
  elsif not public.is_admin() then
    new.verified := old.verified; new.verified_at := old.verified_at; new.trial_until := old.trial_until; new.paid_until := old.paid_until; new.owner := old.owner;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists dk_coach_guard on public.dk_coaches;
create trigger dk_coach_guard before insert or update on public.dk_coaches for each row execute function public._dk_coach_guard();

create or replace function public.dk_coach_live(c public.dk_coaches) returns boolean language sql stable as $$
  select c.published and (c.trial_until > now() or (c.paid_until is not null and c.paid_until + interval '2 days' > now()))
$$;
create or replace function public._dk_coach_mine(p_coach uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.dk_coaches where id = p_coach and owner = auth.uid())
$$;

create table if not exists public.dk_coach_classes (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.dk_coaches(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 60),
  kind text not null default 'private' check (kind in ('private','group')),
  price numeric not null default 0 check (price >= 0),
  price_unit text not null default 'session' check (price_unit in ('hour','session')),
  minutes smallint not null default 60 check (minutes between 15 and 480),
  max_students smallint not null default 1 check (max_students between 1 and 60),
  level text, description text,
  package_sessions smallint check (package_sessions between 2 and 50),
  package_price numeric check (package_price >= 0),
  active boolean not null default true, sort smallint not null default 0,
  created_at timestamptz not null default now()
);
alter table public.dk_coach_classes enable row level security;
create policy coachc_read on public.dk_coach_classes for select using (true);
create policy coachc_write on public.dk_coach_classes for all to authenticated using (public._dk_coach_mine(coach_id)) with check (public._dk_coach_mine(coach_id));
grant select on public.dk_coach_classes to anon, authenticated;
grant insert, update, delete on public.dk_coach_classes to authenticated;

create table if not exists public.dk_coach_slots (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.dk_coaches(id) on delete cascade,
  class_id uuid not null references public.dk_coach_classes(id) on delete cascade,
  starts_at timestamptz not null,
  minutes smallint not null default 60 check (minutes between 15 and 480),
  capacity smallint not null default 1 check (capacity between 1 and 60),
  venue text, note text,
  status text not null default 'open' check (status in ('open','cancelled')),
  created_at timestamptz not null default now()
);
create index if not exists dk_coach_slots_coach on public.dk_coach_slots (coach_id, starts_at);
alter table public.dk_coach_slots enable row level security;
create policy coachs_read on public.dk_coach_slots for select using (true);
create policy coachs_write on public.dk_coach_slots for all to authenticated using (public._dk_coach_mine(coach_id)) with check (public._dk_coach_mine(coach_id));
grant select on public.dk_coach_slots to anon, authenticated;
grant insert, update, delete on public.dk_coach_slots to authenticated;

create table if not exists public.dk_coach_bookings (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.dk_coaches(id) on delete cascade,
  class_id uuid references public.dk_coach_classes(id) on delete set null,
  slot_id uuid references public.dk_coach_slots(id) on delete set null,
  class_title text, slot_at timestamptz,
  member_id uuid, name text not null, phone text, email text, level text, note text,
  kind text not null default 'single' check (kind in ('single','package')),
  sessions_total smallint not null default 1, sessions_used smallint not null default 0,
  amount numeric not null default 0,
  method text not null default 'qr' check (method in ('qr','court')),
  pay_ref text,
  status text not null default 'pending' check (status in ('pending','confirmed','rejected','cancelled','done')),
  paid boolean not null default false,
  coach_notes text,
  token uuid not null default gen_random_uuid() unique,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists dk_coach_bookings_coach on public.dk_coach_bookings (coach_id, created_at desc);
create index if not exists dk_coach_bookings_member on public.dk_coach_bookings (member_id);
alter table public.dk_coach_bookings enable row level security;
create policy coachb_read on public.dk_coach_bookings for select to authenticated using (member_id = auth.uid() or public._dk_coach_mine(coach_id) or public.is_admin());
create policy coachb_edit on public.dk_coach_bookings for update to authenticated using (public._dk_coach_mine(coach_id)) with check (public._dk_coach_mine(coach_id));
create policy coachb_del on public.dk_coach_bookings for delete to authenticated using (public._dk_coach_mine(coach_id));
grant select, update, delete on public.dk_coach_bookings to authenticated;

create table if not exists public.dk_coach_reviews (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.dk_coaches(id) on delete cascade,
  booking_id uuid unique references public.dk_coach_bookings(id) on delete set null,
  member_id uuid, name text, stars smallint not null check (stars between 1 and 5), body text,
  reply text,
  created_at timestamptz not null default now()
);
alter table public.dk_coach_reviews enable row level security;
create policy coachr_read on public.dk_coach_reviews for select using (true);
create policy coachr_reply on public.dk_coach_reviews for update to authenticated using (public._dk_coach_mine(coach_id)) with check (public._dk_coach_mine(coach_id));
grant select on public.dk_coach_reviews to anon, authenticated;
grant update on public.dk_coach_reviews to authenticated;

create table if not exists public.dk_coach_passes (
  id bigint generated always as identity primary key,
  coach_id uuid not null references public.dk_coaches(id) on delete cascade,
  months smallint not null check (months between 1 and 12),
  amount numeric not null,
  reference text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(), reviewed_at timestamptz
);
alter table public.dk_coach_passes enable row level security;
create policy coachp_read on public.dk_coach_passes for select to authenticated using (public._dk_coach_mine(coach_id) or public.is_admin());
grant select on public.dk_coach_passes to authenticated;

-- public page: coach, classes, upcoming schedules with spots left, reviews, and "my" bookings (signed-in or by saved token)
create or replace function public.dk_coach_public(p_slug text, p_tokens uuid[] default null) returns json
language plpgsql stable security definer set search_path to 'public' as $$
declare c public.dk_coaches;
begin
  select * into c from public.dk_coaches where slug = lower(p_slug);
  if not found then return null; end if;
  return json_build_object(
    'coach', to_jsonb(c) - 'verify_note' - 'verify_images' - 'owner' || jsonb_build_object('live', public.dk_coach_live(c), 'mine', c.owner = auth.uid()),
    'owner_member', (select json_build_object('name', m.name, 'handle', m.handle, 'avatar_url', m.avatar_url) from public.dk_members m where m.id = c.owner),
    'classes', coalesce((select json_agg(to_jsonb(k) order by k.sort, k.created_at) from public.dk_coach_classes k where k.coach_id = c.id and k.active), '[]'::json),
    'slots', coalesce((select json_agg(json_build_object('id', s.id, 'class_id', s.class_id, 'starts_at', s.starts_at, 'minutes', s.minutes, 'capacity', s.capacity, 'venue', s.venue, 'note', s.note,
        'taken', (select count(*) from public.dk_coach_bookings b where b.slot_id = s.id and b.status in ('pending','confirmed','done'))) order by s.starts_at)
      from public.dk_coach_slots s where s.coach_id = c.id and s.status = 'open' and s.starts_at > now() - interval '1 hour' and s.starts_at < now() + interval '90 days'), '[]'::json),
    'reviews', coalesce((select json_agg(json_build_object('name', r.name, 'stars', r.stars, 'body', r.body, 'reply', r.reply, 'created_at', r.created_at) order by r.created_at desc) from (select * from public.dk_coach_reviews where coach_id = c.id order by created_at desc limit 30) r), '[]'::json),
    'rating', (select json_build_object('avg', round(avg(stars)::numeric, 1), 'n', count(*)) from public.dk_coach_reviews where coach_id = c.id),
    'mine', coalesce((select json_agg(json_build_object('id', b.id, 'class_title', b.class_title, 'slot_at', b.slot_at, 'kind', b.kind, 'sessions_total', b.sessions_total, 'sessions_used', b.sessions_used,
        'amount', b.amount, 'method', b.method, 'status', b.status, 'paid', b.paid, 'coach_notes', b.coach_notes, 'token', b.token, 'name', b.name,
        'reviewed', exists (select 1 from public.dk_coach_reviews r where r.booking_id = b.id)) order by b.created_at desc)
      from public.dk_coach_bookings b where b.coach_id = c.id and b.status <> 'cancelled' and ((auth.uid() is not null and b.member_id = auth.uid()) or (p_tokens is not null and b.token = any(p_tokens)))), '[]'::json)
  );
end $$;
grant execute on function public.dk_coach_public(text, uuid[]) to anon, authenticated;

-- a trainee books a schedule (or buys a package)
create or replace function public.dk_coach_book(p_class uuid, p_slot uuid, p_package boolean, p_name text, p_phone text, p_email text, p_level text, p_note text, p_method text, p_ref text)
returns json language plpgsql security definer set search_path to 'public' as $$
declare k public.dk_coach_classes; c public.dk_coaches; s public.dk_coach_slots; uid uuid := auth.uid(); nm text := btrim(coalesce(p_name, '')); amt numeric; b public.dk_coach_bookings; taken int;
begin
  select * into k from public.dk_coach_classes where id = p_class and active; if not found then raise exception 'NO_CLASS'; end if;
  select * into c from public.dk_coaches where id = k.coach_id;
  if not public.dk_coach_live(c) then raise exception 'COACH_OFF'; end if;
  if nm = '' and uid is not null then select name into nm from public.dk_members where id = uid; end if;
  if nm is null or nm = '' then raise exception 'NEED_NAME'; end if;
  if uid is null and nullif(btrim(coalesce(p_phone, '')), '') is null then raise exception 'NEED_PHONE'; end if;
  if p_method not in ('qr','court') then raise exception 'BAD_METHOD'; end if;
  if p_method = 'court' and not c.allow_court_pay then raise exception 'NO_COURT_PAY'; end if;
  if p_method = 'qr' and nullif(btrim(coalesce(p_ref, '')), '') is null then raise exception 'NEED_REF'; end if;
  if (select count(*) from public.dk_coach_bookings where coach_id = c.id and member_id is null and created_at > now() - interval '10 minutes') >= 20 then raise exception 'RATE_LIMIT'; end if;
  if coalesce(p_package, false) then
    if k.package_sessions is null or k.package_price is null then raise exception 'NO_PACKAGE'; end if;
    amt := k.package_price;
    insert into public.dk_coach_bookings (coach_id, class_id, slot_id, class_title, member_id, name, phone, email, level, note, kind, sessions_total, amount, method, pay_ref)
    values (c.id, k.id, null, k.title, uid, left(nm, 60), left(p_phone, 30), left(p_email, 80), left(p_level, 40), left(p_note, 300), 'package', k.package_sessions, amt, p_method, case when p_method = 'qr' then left(p_ref, 40) end)
    returning * into b;
  else
    select * into s from public.dk_coach_slots where id = p_slot and class_id = k.id for update;
    if not found or s.status <> 'open' then raise exception 'NO_SLOT'; end if;
    if s.starts_at < now() then raise exception 'SLOT_PAST'; end if;
    if uid is not null and exists (select 1 from public.dk_coach_bookings where slot_id = s.id and member_id = uid and status in ('pending','confirmed')) then raise exception 'ALREADY'; end if;
    select count(*) into taken from public.dk_coach_bookings where slot_id = s.id and status in ('pending','confirmed','done');
    if taken >= s.capacity then raise exception 'FULL'; end if;
    amt := case when k.price_unit = 'hour' then round(k.price * s.minutes / 60.0, 2) else k.price end;
    insert into public.dk_coach_bookings (coach_id, class_id, slot_id, class_title, slot_at, member_id, name, phone, email, level, note, kind, amount, method, pay_ref)
    values (c.id, k.id, s.id, k.title, s.starts_at, uid, left(nm, 60), left(p_phone, 30), left(p_email, 80), left(p_level, 40), left(p_note, 300), 'single', amt, p_method, case when p_method = 'qr' then left(p_ref, 40) end)
    returning * into b;
  end if;
  return json_build_object('id', b.id, 'token', b.token, 'status', b.status, 'amount', b.amount);
end $$;
grant execute on function public.dk_coach_book(uuid, uuid, boolean, text, text, text, text, text, text, text) to anon, authenticated;

create or replace function public.dk_coach_cancel(p_token uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare b public.dk_coach_bookings;
begin
  select * into b from public.dk_coach_bookings where token = p_token or (id = p_token and member_id = auth.uid());
  if not found then raise exception 'NOT_FOUND'; end if;
  if b.status not in ('pending','confirmed') then raise exception 'NOT_ALLOWED'; end if;
  if b.status = 'confirmed' and b.slot_at is not null and b.slot_at < now() + interval '12 hours' then raise exception 'TOO_LATE'; end if;
  update public.dk_coach_bookings set status = 'cancelled', updated_at = now() where id = b.id;
end $$;
grant execute on function public.dk_coach_cancel(uuid) to anon, authenticated;

create or replace function public.dk_coach_review(p_token uuid, p_stars int, p_body text) returns void language plpgsql security definer set search_path to 'public' as $$
declare b public.dk_coach_bookings;
begin
  select * into b from public.dk_coach_bookings where token = p_token or (id = p_token and member_id = auth.uid());
  if not found then raise exception 'NOT_FOUND'; end if;
  if b.status not in ('confirmed','done') or not (b.status = 'done' or b.sessions_used > 0 or (b.slot_at is not null and b.slot_at < now())) then raise exception 'NOT_YET'; end if;
  if p_stars not between 1 and 5 then raise exception 'BAD_STARS'; end if;
  insert into public.dk_coach_reviews (coach_id, booking_id, member_id, name, stars, body) values (b.coach_id, b.id, b.member_id, b.name, p_stars, left(nullif(btrim(coalesce(p_body, '')), ''), 600))
  on conflict (booking_id) do update set stars = excluded.stars, body = excluded.body, created_at = now();
end $$;
grant execute on function public.dk_coach_review(uuid, int, text) to anon, authenticated;

-- billing: ₱88 per month, paid by QR to DinkyKong, approved by the owner
create or replace function public.dk_coach_pass_buy(p_months int, p_ref text) returns void language plpgsql security definer set search_path to 'public' as $$
declare c public.dk_coaches;
begin
  select * into c from public.dk_coaches where owner = auth.uid(); if not found then raise exception 'NO_COACH'; end if;
  if p_months not in (1, 3, 6, 12) then raise exception 'BAD_MONTHS'; end if;
  if nullif(btrim(coalesce(p_ref, '')), '') is null then raise exception 'NEED_REF'; end if;
  if exists (select 1 from public.dk_coach_passes where coach_id = c.id and status = 'pending') then raise exception 'PENDING_EXISTS'; end if;
  insert into public.dk_coach_passes (coach_id, months, amount, reference) values (c.id, p_months, 88 * p_months, left(btrim(p_ref), 40));
end $$;
grant execute on function public.dk_coach_pass_buy(int, text) to authenticated;

create or replace function public.dk_coach_pass_review(p_id bigint, p_approve boolean) returns void language plpgsql security definer set search_path to 'public' as $$
declare p public.dk_coach_passes; c public.dk_coaches; base timestamptz;
begin
  if not public.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  select * into p from public.dk_coach_passes where id = p_id for update; if not found or p.status <> 'pending' then raise exception 'NOT_FOUND'; end if;
  update public.dk_coach_passes set status = case when p_approve then 'approved' else 'rejected' end, reviewed_at = now() where id = p.id;
  if p_approve then
    select * into c from public.dk_coaches where id = p.coach_id;
    base := greatest(now(), coalesce(c.paid_until, now()), c.trial_until);
    update public.dk_coaches set paid_until = base + make_interval(months => p.months) where id = c.id;
  end if;
end $$;
grant execute on function public.dk_coach_pass_review(bigint, boolean) to authenticated;

-- verification: anyone can be a coach; DinkyKong gives the verified badge to known coaches with simple proof
create or replace function public.dk_coach_verify_request(p_note text, p_images text[]) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if nullif(btrim(coalesce(p_note, '')), '') is null and coalesce(array_length(p_images, 1), 0) = 0 then raise exception 'NEED_PROOF'; end if;
  update public.dk_coaches set verify_note = left(p_note, 600), verify_images = p_images[1:6], verify_requested_at = now() where owner = auth.uid();
  if not found then raise exception 'NO_COACH'; end if;
end $$;
grant execute on function public.dk_coach_verify_request(text, text[]) to authenticated;

create or replace function public.dk_coach_verify(p_coach uuid, p_on boolean) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  update public.dk_coaches set verified = p_on, verified_at = case when p_on then now() end, verify_requested_at = case when p_on then verify_requested_at else null end where id = p_coach;
end $$;
grant execute on function public.dk_coach_verify(uuid, boolean) to authenticated;

-- admin list for the owner console
create or replace function public.dk_admin_coaches() returns json language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  return json_build_object(
    'coaches', coalesce((select json_agg(json_build_object('id', c.id, 'slug', c.slug, 'name', c.name, 'logo_url', c.logo_url, 'verified', c.verified, 'verify_note', c.verify_note, 'verify_images', c.verify_images,
        'verify_requested_at', c.verify_requested_at, 'trial_until', c.trial_until, 'paid_until', c.paid_until, 'phone', c.phone, 'email', c.email, 'created_at', c.created_at) order by c.verify_requested_at desc nulls last, c.created_at desc) from public.dk_coaches c), '[]'::json),
    'passes', coalesce((select json_agg(json_build_object('id', p.id, 'coach', c.name, 'slug', c.slug, 'months', p.months, 'amount', p.amount, 'reference', p.reference, 'status', p.status, 'created_at', p.created_at) order by p.created_at desc)
      from public.dk_coach_passes p join public.dk_coaches c on c.id = p.coach_id where p.created_at > now() - interval '120 days'), '[]'::json));
end $$;
grant execute on function public.dk_admin_coaches() to authenticated;
