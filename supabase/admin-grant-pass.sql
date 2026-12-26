-- Owner/admin: grant a player a day/month pass, or a pass that never expires ("forever").
create or replace function public.admin_grant_pass(target_email text, p_kind text, p_count integer default 1, note text default null)
returns timestamptz
language plpgsql
security definer
set search_path to 'public'
as $function$
declare uid uuid; until_ts timestamptz; base timestamptz;
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;
  select id, pass_until into uid, base from public.profiles where email = lower(trim(target_email));
  if uid is null then raise exception 'USER_NOT_FOUND'; end if;
  if p_kind = 'forever' then
    until_ts := timestamptz '2099-12-31 23:59:59+00';
  elsif p_kind = 'months' and p_count between 1 and 120 then
    until_ts := greatest(coalesce(base, now()), now()) + make_interval(months => p_count);
  elsif p_kind = 'days' and p_count between 1 and 3650 then
    until_ts := greatest(coalesce(base, now()), now()) + make_interval(days => p_count);
  else
    raise exception 'BAD_PASS_REQUEST';
  end if;
  update public.profiles set pass_until = until_ts where id = uid;
  insert into public.credit_ledger(user_id, delta, reason, created_by)
  values (uid, 0, coalesce(nullif(trim(note),''), 'Pass granted: ' || case when p_kind = 'forever' then 'forever' else p_count || ' ' || p_kind end), auth.uid());
  return until_ts;
end $function$;
