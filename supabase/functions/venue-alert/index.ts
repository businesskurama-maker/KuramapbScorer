// venue-alert: called by database triggers.
//  { booking: id } → push to the venue owner + staff devices (new booking request, or payment sent)
//  { payment: id } → push to the DinkyKong owner (a court owner paid the monthly fee)
// Each booking status / payment is announced once (claimed with an update), and only while it is fresh.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import webpush from 'npm:web-push@3.6.7';

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
const fmtH = (h: number) => { const s = h % 12 || 12; return s + (h < 12 || h === 24 ? ' AM' : ' PM'); };

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false }, 405);
  let body: { booking?: number; payment?: number } = {};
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
    payload = JSON.stringify({ title: 'Court booking fee · PHP ' + p.amount, body: (v?.name || 'A venue') + ' · ' + p.courts + ' court' + (p.courts > 1 ? 's' : '') + ' · ref …' + p.reference + '\nTap to check and approve.', count: 1, url: '/owner/', tag: 'venuepay-' + p.id });
  } else return json({ ok: false }, 400);

  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency: 'high' }); sent++; }
    catch (e) { const code = (e as { statusCode?: number }).statusCode; if (code === 404 || code === 410) await sb.from(table).delete().eq('id', s.id); }
  }));
  return json({ ok: true, sent });
});
