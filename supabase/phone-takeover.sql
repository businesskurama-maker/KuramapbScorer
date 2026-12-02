-- Phone takeover instead of "Locked to another phone".
-- start_pass / start_live_pass (a fresh scan + sign-in) now MOVE the account to the phone that scanned.
-- recheck_pass is the scoreboard's quiet 5-minute re-check: it never moves the account, so an OLD phone
-- cannot pull it back by itself — it gets OTHER_DEVICE and is signed out of the scoreboard.
-- Each switch is written to the ledger (delta 0, "Phone switched") so the owner can still see it.

create or replace function public._take_device(p_uid uuid, p_old text, p_device text, p_takeover boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_old is null then
    update public.profiles set bound_device = p_device where id = p_uid;
  elsif p_old <> p_device then
    if not p_takeover then raise exception 'OTHER_DEVICE'; end if;
    update public.profiles set bound_device = p_device where id = p_uid;
    insert into public.credit_ledger(user_id, delta, reason, created_by) values (p_uid, 0, 'Phone switched', p_uid);
  end if;
end $$;

create or replace function public._solo_pass(p_device text, p_takeover boolean)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  if coalesce(length(p_device),0) < 16 then raise exception 'NO_DEVICE'; end if;
  select * into p from public.profiles where id = auth.uid() for update;
  if not found then raise exception 'NO_PROFILE'; end if;
  perform public._take_device(p.id, p.bound_device, p_device, p_takeover);
  if p.pass_until is not null and p.pass_until > now() then return p.pass_until; end if;
  if public._trial_ok(p, p_device) then
    update public.profiles set pass_until = p.trial_until where id = p.id;
    return p.trial_until;
  end if;
  if p.hours_balance < 1 then raise exception 'NO_CREDITS'; end if;
  update public.profiles set pass_until = now() + make_interval(hours => p.hours_balance), hours_balance = 0
   where id = p.id returning pass_until into p.pass_until;
  insert into public.credit_ledger(user_id, delta, reason, created_by) values (p.id, -p.hours_balance, 'Pass started', p.id);
  return p.pass_until;
end $$;

create or replace function public.start_pass(p_device text)
returns timestamptz language sql security definer set search_path = public as $$
  select public._solo_pass(p_device, true);
$$;

create or replace function public.recheck_pass(p_device text)
returns timestamptz language sql security definer set search_path = public as $$
  select public._solo_pass(p_device, false);
$$;

create or replace function public.start_live_pass(p_device text)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  if coalesce(length(p_device), 0) < 16 then raise exception 'NO_DEVICE'; end if;
  select * into p from public.profiles where id = auth.uid() for update;
  if not found then raise exception 'NO_PROFILE'; end if;
  perform public._take_device(p.id, p.bound_device, p_device, true);
  if p.live_until is not null and p.live_until > now() then return p.live_until; end if;
  if p.live_hours < 1 then raise exception 'NO_LIVE_PASS'; end if;
  update public.profiles set live_until = now() + make_interval(hours => p.live_hours), live_hours = 0
    where id = p.id returning live_until into p.live_until;
  insert into public.credit_ledger(user_id, delta, reason, created_by) values (p.id, -p.live_hours, 'LIVE pass started', p.id);
  return p.live_until;
end $$;

revoke all on function public._take_device(uuid, text, text, boolean) from public, anon, authenticated;
revoke all on function public._solo_pass(text, boolean) from public, anon, authenticated;
revoke all on function public.recheck_pass(text) from public, anon;
grant execute on function public.recheck_pass(text) to authenticated;
notify pgrst, 'reload schema';
