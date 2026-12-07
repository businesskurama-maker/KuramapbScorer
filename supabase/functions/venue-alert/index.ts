// venue-alert: called by database triggers.
//  { booking: id } → push to the venue owner + staff devices (new booking request, or payment sent)
//  { payment: id } → push to the DinkyKong owner (a court owner paid the monthly fee)
//  { msg: id }     → push to the venue owner + staff devices (a player sent a chat message)
//  { verify: venue } → push to the DinkyKong owner (a court owner asked for the Verified badge)
//  { oppass: id }  → push to the DinkyKong owner (an open play organizer paid for a pass)
//  { coachbooking: id } → push to the coach's phones (new trainee booking, or a trainee cancelled)
//  { coachmsg: id }  → push to the coach's phones (a trainee sent a chat message)
//  { coachpass: id } → push to the DinkyKong owner (a coach paid ₱88 by QR Ph)
//  { coachverify: coach } → push to the DinkyKong owner (a coach asked for the verified badge)
// Each booking status / payment is announced once (claimed with an update), and only while it is fresh.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import webpush from 'npm:web-push@3.6.7';

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
const fmtH = (h: number) => { const s = h % 12 || 12; return s + (h < 12 || h === 24 ? ' AM' : ' PM'); };

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false }, 405);
  let body: { booking?: number; payment?: number; msg?: number; verify?: string; oppass?: number; coachbooking?: string; coachmsg?: string; coachpass?: string; coachverify?: string } = {};
  try { body = await req.json(); } catch { return json({ ok: false }, 400); }
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: cfg } = await sb.from('push_config').select('vapid_public,vapid_private,vapid_subject').eq('id', 1).single();
  if (!cfg) return json({ ok: true, sent: 0 });
  webpush.setVapidDetails(cfg.vapid_subject, cfg.vapid_public, cfg.vapid_private);
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();

  let subs: { id: number; endpoint: string; p256dh: string; auth: string }[] = [];
  let payload = '', table = '';
  if (body.booking) {
    const { data: b } = await sb.from('dk_bookings').select('id,venue_id,court_id,name,day,start_hour,hours,amount,method,status,notified_status,created_at').eq('id', Number(body.booking)).maybeSingle();
    if (!b || !['pending', 'paid'].includes(b.status) || b.notified_status === b.status) return json({ ok: true, skipped: true });
    const { data: claimed } = await sb.from('dk_bookings').update({ notified_status: b.status }).eq('id', b.id).eq('status', b.status).or('notified_status.is.null,notified_status.neq.' + b.status).select('id').maybeSingle();
    if (!claimed) return json({ ok: true, skipped: true });
    const [{ data: v }, { data: c }, { count }, { data: s }] = await Promise.all([
      sb.from('dk_venues').select('name').eq('id', b.venue_id).single(),
      sb.from('dk_venue_courts').select('name').eq('id', b.court_id).single(),
      sb.from('dk_bookings').select('id', { count: 'exact', head: true }).eq('venue_id', b.venue_id).in('status', ['pending', 'paid']),
      sb.from('dk_venue_push').select('id,endpoint,p256dh,auth').eq('venue_id', b.venue_id),
    ]);
    subs = s || []; table = 'dk_venue_push';
    const day = new Date(b.day + 'T00:00:00').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' });
    payload = JSON.stringify({
      title: (b.status === 'paid' ? 'Payment sent · ' : 'New booking · ') + (v?.name || 'your courts'),
      body: (b.name || 'A player') + ' · ' + (c?.name || 'Court') + ' · ' + day + ' ' + fmtH(b.start_hour) + '–' + fmtH(b.start_hour + b.hours) + ' · PHP ' + b.amount + (b.method === 'court' ? ' (pay at court)' : '') + '\nTap to approve.',
      count: count ?? 1, url: '/venue.html', tag: 'booking-' + b.id,
    });
  } else if (body.payment) {
    const { data: p } = await sb.from('dk_venue_payments').update({ notified_at: new Date().toISOString() }).eq('id', Number(body.payment)).eq('status', 'pending').is('notified_at', null).gte('created_at', since).select('id,venue_id,amount,courts,reference').maybeSingle();
    if (!p) return json({ ok: true, skipped: true });
    const [{ data: v }, { data: s }] = await Promise.all([sb.from('dk_venues').select('name').eq('id', p.venue_id).single(), sb.from('push_subscriptions').select('id,endpoint,p256dh,auth')]);
    subs = s || []; table = 'push_subscriptions';
    payload = JSON.stringify({ title: 'Court booking fee · PHP ' + p.amount, body: (v?.name || 'A venue') + ' · ' + p.courts + ' court' + (p.courts > 1 ? 's' : '') + ' · ref …' + p.reference + '\nTap to check and approve.', count: 1, url: '/owner/?tab=ven', tag: 'venuepay-' + p.id });
  } else if (body.msg) {
    const { data: m } = await sb.from('dk_venue_msgs').update({ notified: true }).eq('id', Number(body.msg)).eq('notified', false).eq('from_venue', false).gte('created_at', since).select('id,venue_id,customer,body').maybeSingle();
    if (!m) return json({ ok: true, skipped: true });
    const [{ data: v }, { data: who }, { data: s }] = await Promise.all([
      sb.from('dk_venues').select('name').eq('id', m.venue_id).single(),
      sb.from('dk_members').select('name').eq('id', m.customer).maybeSingle(),
      sb.from('dk_venue_push').select('id,endpoint,p256dh,auth').eq('venue_id', m.venue_id),
    ]);
    subs = s || []; table = 'dk_venue_push';
    payload = JSON.stringify({ title: (who?.name || 'A player') + ' · ' + (v?.name || 'your courts'), body: String(m.body).slice(0, 180), url: '/venue.html?tab=chat&c=' + m.customer, tag: 'chat-' + m.venue_id + '-' + m.customer });
  } else if (body.verify) {
    const { data: v } = await sb.from('dk_venues').select('name,address,verify_requested_at').eq('id', String(body.verify)).maybeSingle();
    if (!v || !v.verify_requested_at || new Date(v.verify_requested_at).getTime() < Date.now() - 10 * 60 * 1000) return json({ ok: true, skipped: true });
    const { data: s } = await sb.from('push_subscriptions').select('id,endpoint,p256dh,auth');
    subs = s || []; table = 'push_subscriptions';
    payload = JSON.stringify({ title: 'Verification request · ' + v.name, body: (v.address || '') + '\nTap to review in Venues.', url: '/owner/?tab=ven', tag: 'verify-' + body.verify });
  } else if (body.oppass) {
    const { data: p } = await sb.from('dk_op_passes').update({ notified_at: new Date().toISOString() }).eq('id', Number(body.oppass)).eq('status', 'pending').is('notified_at', null).gte('created_at', since).select('id,organizer,kind,courts,amount,reference').maybeSingle();
    if (!p) return json({ ok: true, skipped: true });
    const [{ data: m }, { data: s }] = await Promise.all([sb.from('dk_members').select('name').eq('id', p.organizer).maybeSingle(), sb.from('push_subscriptions').select('id,endpoint,p256dh,auth')]);
    subs = s || []; table = 'push_subscriptions';
    payload = JSON.stringify({ title: 'Open play pass · PHP ' + p.amount, body: (m?.name || 'An organizer') + ' · ' + p.courts + ' court' + (p.courts > 1 ? 's' : '') + ' · ' + p.kind + ' · ref …' + p.reference + '\nTap to check and approve.', url: '/owner/?tab=opx', tag: 'oppass-' + p.id });
  } else if (body.coachbooking) {
    const { data: b } = await sb.from('dk_coach_bookings').select('id,coach_id,name,class_title,slot_at,kind,sessions_total,amount,method,status,notified_status,created_at').eq('id', String(body.coachbooking)).maybeSingle();
    if (!b || !['pending', 'cancelled'].includes(b.status) || b.notified_status === b.status) return json({ ok: true, skipped: true });
    const { data: claimed } = await sb.from('dk_coach_bookings').update({ notified_status: b.status }).eq('id', b.id).eq('status', b.status).or('notified_status.is.null,notified_status.neq.' + b.status).select('id').maybeSingle();
    if (!claimed) return json({ ok: true, skipped: true });
    const [{ count }, { data: s }] = await Promise.all([
      sb.from('dk_coach_bookings').select('id', { count: 'exact', head: true }).eq('coach_id', b.coach_id).eq('status', 'pending'),
      sb.from('dk_coach_push').select('id,endpoint,p256dh,auth').eq('coach_id', b.coach_id),
    ]);
    subs = s || []; table = 'dk_coach_push';
    const when = b.kind === 'package' ? b.sessions_total + '-session package' : b.slot_at ? new Date(b.slot_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    payload = JSON.stringify({
      title: (b.status === 'cancelled' ? 'Booking cancelled · ' : 'New trainee · ') + (b.name || 'A trainee'),
      body: (b.class_title || 'Class') + ' · ' + when + ' · PHP ' + b.amount + (b.status === 'cancelled' ? '' : (b.method === 'court' ? ' (pay at court)' : ' (QR paid — check the ref)') + '\nTap to approve.'),
      count: count ?? 1, url: '/coach/', tag: 'coachbk-' + b.id,
    });
  } else if (body.coachmsg) {
    const { data: m } = await sb.from('dk_coach_msgs').update({ notified: true }).eq('id', Number(body.coachmsg)).eq('notified', false).eq('from_coach', false).gte('created_at', since).select('id,coach_id,thread_id,body').maybeSingle();
    if (!m) return json({ ok: true, skipped: true });
    const [{ data: t }, { data: s }] = await Promise.all([
      sb.from('dk_coach_threads').select('name').eq('id', m.thread_id).maybeSingle(),
      sb.from('dk_coach_push').select('id,endpoint,p256dh,auth').eq('coach_id', m.coach_id),
    ]);
    subs = s || []; table = 'dk_coach_push';
    payload = JSON.stringify({ title: (t?.name || 'A trainee') + ' · message', body: String(m.body).slice(0, 180), url: '/coach/?tab=chat&t=' + m.thread_id, tag: 'coachchat-' + m.thread_id });
  } else if (body.coachpass) {
    const { data: p } = await sb.from('dk_coach_passes').update({ notified_at: new Date().toISOString() }).eq('id', Number(body.coachpass)).eq('status', 'pending').is('notified_at', null).gte('created_at', since).select('id,coach_id,months,amount,reference').maybeSingle();
    if (!p) return json({ ok: true, skipped: true });
    const [{ data: c }, { data: s }] = await Promise.all([sb.from('dk_coaches').select('name').eq('id', p.coach_id).maybeSingle(), sb.from('push_subscriptions').select('id,endpoint,p256dh,auth')]);
    subs = s || []; table = 'push_subscriptions';
    payload = JSON.stringify({ title: 'Coach plan · PHP ' + p.amount, body: (c?.name || 'A coach') + ' · ' + p.months + ' month' + (p.months > 1 ? 's' : '') + ' · ref …' + p.reference + '\nTap to check and approve.', url: '/owner/?tab=cox', tag: 'coachpass-' + p.id });
  } else if (body.coachverify) {
    const { data: c } = await sb.from('dk_coaches').select('name,verify_requested_at').eq('id', String(body.coachverify)).maybeSingle();
    if (!c || !c.verify_requested_at || new Date(c.verify_requested_at).getTime() < Date.now() - 10 * 60 * 1000) return json({ ok: true, skipped: true });
    const { data: s } = await sb.from('push_subscriptions').select('id,endpoint,p256dh,auth');
    subs = s || []; table = 'push_subscriptions';
    payload = JSON.stringify({ title: 'Verified badge request · ' + c.name, body: 'A coach sent proof for the verified badge.\nTap to review in Coaches.', url: '/owner/?tab=cox', tag: 'coachverify-' + body.coachverify });
  } else return json({ ok: false }, 400);

  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency: 'high' }); sent++; }
    catch (e) { const code = (e as { statusCode?: number }).statusCode; if (code === 404 || code === 410) await sb.from(table).delete().eq('id', s.id); }
  }));
  return json({ ok: true, sent });
});
