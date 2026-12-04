/* DinkyKong Court Booking — public venue page (/book/<slug>) and the venue directory (/book/).
 * Players sign in with Google, pick a court + date + hourly slots, and pay the venue by QR (reference / receipt)
 * or at the court. The venue owner approves in venue.html. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const peso = (n) => '₱' + Number(n || 0).toLocaleString('en-PH');
  const fmtH = (h) => { h = ((h % 24) + 24) % 24; const s = h % 12 || 12; return s + (h < 12 ? ' AM' : ' PM'); };
  const fmtRange = (a, n) => fmtH(a) + ' – ' + fmtH(a + n);
  // one-hour block label, e.g. "2–3 PM", "11 AM–12 PM"
  const fmtSlot = (h) => { const a = fmtH(h), b = fmtH(h + 1); return a.slice(-2) === b.slice(-2) ? a.slice(0, -3) + '–' + b : a + '–' + b; };
  const TZ = 'Asia/Manila';
  const manilaNow = () => { const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date()); const g = (t) => p.find((x) => x.type === t).value; return { day: g('year') + '-' + g('month') + '-' + g('day'), hour: Number(g('hour')) % 24 }; };
  const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const dayLabel = (iso, opt) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-PH', Object.assign({ timeZone: 'UTC' }, opt));
  const isWeekend = (iso) => { const w = new Date(iso + 'T00:00:00Z').getUTCDay(); return w === 0 || w === 6; };
  function toast(t) { const e = $('bkToast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 3200); }
  const ERR = { EMPTY: 'Type a message', TOO_LONG: 'Message is too long', NEED_PROFILE: 'Create your DinkyKong profile first', NOT_SIGNED_IN: 'Please sign in first', VENUE_OFF: 'This venue isn’t taking online bookings', NOT_SIGNED_IN: 'Please sign in first', VENUE_PAUSED: 'Online booking is paused at this venue', COURT_UNAVAILABLE: 'That court is not open for booking', BAD_TIME: 'That time is no longer available', BAD_METHOD: 'Choose a payment option', NEED_PHONE: 'Enter your mobile number', RATE_LIMIT: 'Too many bookings — try again later', TOO_MANY_PENDING: 'You already have 4 bookings waiting for the venue', SLOT_TAKEN: 'Someone just booked that time — pick another slot', TOO_LATE: 'Too late to cancel online — please contact the venue', NOT_ALLOWED: 'That booking can no longer be changed', BAD_IMAGE: 'Upload the receipt again' };
  const errMsg = (e) => { const m = String((e && e.message) || e || ''); const k = Object.keys(ERR).find((x) => m.includes(x)); return k ? ERR[k] : 'Something went wrong — check the internet connection'; };

  const slug = (location.pathname.match(/\/book\/([a-z0-9-]+)/) || [])[1] || new URLSearchParams(location.search).get('v') || '';
  let sb = null, me = null, V = null, courts = [], day = null, busy = [], sel = null, mine = [], courtId = null;
  let member = null, following = false, fCount = 0, chatUnread = 0, chatCh = null, chatMsgs = [];
  const isLive = (v) => v.published !== false && (new Date(v.trial_until) > new Date() || (v.paid_until && new Date(v.paid_until).getTime() + 2 * 86400e3 > Date.now()));
  function bookableCourts() {
    const act = courts.filter((c) => c.active).sort((a, b) => a.sort - b.sort || a.id - b.id);
    return new Date(V.trial_until) > new Date() ? act : act.slice(0, Math.max(0, V.courts_paid));
  }
  const rateAt = (c, iso, h) => ((h >= V.peak_from && h < V.peak_to) || (V.weekend_peak && isWeekend(iso)) ? c.rate_peak : c.rate_off);
  const price = (c, iso, s, n) => { let t = 0; for (let h = s; h < s + n; h++) t += rateAt(c, iso, h); return t; };

  /* ---------- boot ---------- */
  (async () => {
    try { await PBAuth.init(); } catch (e) { $('bkMain').innerHTML = '<div class="bk-empty">This page needs an internet connection.</div>'; return; }
    sb = PBAuth.client; me = PBAuth.user;
    paintMe();
    PBAuth.onChange(() => { const was = me && me.id; me = PBAuth.user; paintMe(); if ((me && me.id) !== was && V) { loadMine(); loadSocial(); if ($('bkSheet').dataset.step === 'signin' && me) openCheckout(); else if ($('bkSheet').dataset.step === 'signin-chat' && me) openChat(); } });
    if (!slug) { directory(); return; }
    const { data: v } = await sb.from('dk_venues').select('*').eq('slug', slug).maybeSingle();
    if (!v) { $('bkMain').innerHTML = '<div class="bk-empty"><b>Venue not found</b><p>Check the link, or browse all DinkyKong courts.</p><a class="bk-btn" href="/book/">See all courts</a></div>'; return; }
    if (v.published === false) { $('bkMain').innerHTML = '<div class="bk-empty"><b>' + esc(v.name) + ' isn’t taking online bookings</b><p>' + (v.phone ? 'Contact the venue at <a href="tel:' + esc(v.phone) + '">' + esc(v.phone) + '</a>, or browse' : 'Browse') + ' other DinkyKong courts.</p><a class="bk-btn" href="/book/">See all courts</a></div>'; return; }
    V = v;
    const { data: cs } = await sb.from('dk_venue_courts').select('*').eq('venue_id', V.id).order('sort').order('id');
    courts = cs || [];
    document.title = V.name + ' · Book a court';
    document.documentElement.style.setProperty('--brand', V.color || '#39ff14');
    $('bkTitle').textContent = V.name; $('bkBrand').href = location.pathname;
    if (V.logo_url) $('bkLogo').src = V.logo_url;
    day = manilaNow().day;
    renderVenue();
    await loadBusy(); loadMine(); loadSocial();
    if (new URLSearchParams(location.search).get('chat') === '1') setTimeout(openChat, 300);
    setInterval(() => { if (!document.hidden && !$('bkModal').classList.contains('hidden') === false) loadBusy(); }, 30000);
  })();
  function paintMe() {
    const b = $('bkMe');
    if (me) { const n = (PBAuth.profile && PBAuth.profile.full_name) || me.email || 'You'; b.textContent = n.split(' ')[0].split('@')[0]; b.title = 'Signed in as ' + (me.email || ''); b.onclick = () => { const m = $('myList'); if (m) m.scrollIntoView({ behavior: 'smooth', block: 'start' }); }; }
    else { b.textContent = 'Sign in'; b.onclick = () => PBAuth.signIn(location.pathname + location.search); }
  }

  /* ---------- directory: every venue with online booking open ---------- */
  async function directory() {
    document.title = 'Book a court · DinkyKong';
    const [{ data: vs }, { data: cs }] = await Promise.all([sb.from('dk_venues').select('id,slug,name,tagline,logo_url,address,photos,color,trial_until,paid_until,courts_paid,published,verified'), sb.from('dk_venue_courts').select('venue_id,rate_off,rate_peak,active')]);
    const list = (vs || []).filter(isLive);
    $('bkMain').innerHTML = '<section class="bk-dir-head"><h1>Book a pickleball court</h1><p>Courts that take bookings on DinkyKong. Pick a venue, choose your time, pay the venue directly.</p></section>'
      + (list.length ? '<div class="bk-dir">' + list.map((v) => {
        const rates = (cs || []).filter((c) => c.venue_id === v.id && c.active).map((c) => Math.min(c.rate_off, c.rate_peak)).filter((x) => x > 0);
        return '<a class="bk-vc" href="/book/' + esc(v.slug) + '" style="--brand:' + esc(v.color) + '"><div class="bk-vc-img">' + (v.photos && v.photos[0] ? '<img src="' + esc(v.photos[0]) + '" alt="" loading="lazy">' : '') + '</div>'
          + '<div class="bk-vc-body">' + (v.logo_url ? '<img class="bk-vc-logo" src="' + esc(v.logo_url) + '" alt="">' : '') + '<b>' + esc(v.name) + (v.verified ? VB : '') + '</b><span>' + esc(v.address || v.tagline || '') + '</span>'
          + '<div class="bk-vc-foot">' + (rates.length ? '<small>from <b>' + peso(Math.min.apply(null, rates)) + '</b>/hour</small>' : '<small>&nbsp;</small>') + '<i>Book →</i></div></div></a>';
      }).join('') + '</div>' : '<div class="bk-empty"><b>No courts yet</b><p>Court owners can open online booking from the DinkyKong app → Court Booking.</p></div>')
      + '<section class="bk-owner-cta"><div><b>Own pickleball courts?</b><p>Take bookings online for ₱188 per court per month — no fees per booking. 7-day free trial.</p></div><a class="bk-btn" href="/venue.html">Start your booking page</a></section>';
  }

  /* ---------- venue page ---------- */
  function renderVenue() {
    const live = isLive(V), bc = bookableCourts();
    if (!courtId || !bc.some((c) => c.id === courtId)) courtId = bc[0] ? bc[0].id : null;
    const photos = (V.photos || []).filter(Boolean);
    const dir = directionsUrl();
    const acts = ['<button type="button" class="bk-act pri" id="bkChat">' + IC.chat + '<span>Chat</span><i class="bk-act-n hidden" id="bkChatN">0</i></button>',
      V.phone ? '<a class="bk-act" href="tel:' + esc(V.phone.replace(/[^0-9+]/g, '')) + '">' + IC.phone + '<span>Call</span></a>' : '',
      dir ? '<a class="bk-act" href="' + esc(dir) + '" target="_blank" rel="noopener">' + IC.nav + '<span>Directions</span></a>' : '',
      V.messenger_url ? '<a class="bk-act" href="' + esc(V.messenger_url) + '" target="_blank" rel="noopener">' + IC.msgr + '<span>Messenger</span></a>' : '',
      V.fb_url ? '<a class="bk-act" href="' + esc(V.fb_url) + '" target="_blank" rel="noopener">' + IC.fb + '<span>Facebook</span></a>' : ''].join('');
    $('bkMain').innerHTML =
      '<section class="bk-hero">'
      + '<div class="bk-car" id="bkCar">' + (photos.length ? photos.map((u, i) => '<img src="' + esc(u) + '" alt="' + esc(V.name) + ' photo ' + (i + 1) + '" class="' + (i ? '' : 'on') + '"' + (i ? ' loading="lazy"' : '') + '>').join('') : '<div class="bk-car-ph"></div>')
      + (photos.length > 1 ? '<div class="bk-dots">' + photos.map((_, i) => '<button type="button" data-i="' + i + '" class="' + (i ? '' : 'on') + '" aria-label="Photo ' + (i + 1) + '"></button>').join('') + '</div>' : '') + '</div>'
      + '<div class="bk-id">' + (V.logo_url ? '<img class="bk-id-logo" src="' + esc(V.logo_url) + '" alt="">' : '<span class="bk-id-logo ph">' + esc(V.name.slice(0, 2).toUpperCase()) + '</span>')
      + '<div class="bk-id-t"><div class="bk-name"><h1>' + esc(V.name) + '</h1>' + (V.verified ? '<span class="bk-vb" title="Verified by DinkyKong">' + VB + 'Verified court</span>' : '') + '</div>'
      + '<div class="bk-fl"><span id="bkFc"><b>' + fCount + '</b> follower' + (fCount === 1 ? '' : 's') + '</span><button type="button" class="bk-follow" id="bkFollow">' + IC.plus + '<span>Follow</span></button></div>'
      + (V.tagline ? '<p>' + esc(V.tagline) + '</p>' : '') + (V.address ? '<span class="bk-addr">' + IC.pin + esc(V.address) + '</span>' : '') + '</div>'
      + (acts ? '<div class="bk-acts">' + acts + '</div>' : '') + '</div>'
      + (V.bio ? '<p class="bk-bio">' + esc(V.bio) + '</p>' : '') + '</section>'
      + (live ? '' : '<div class="bk-paused">' + IC.info + '<div><b>Online booking is paused</b><span>Please contact the venue directly' + (V.phone ? ' at ' + esc(V.phone) : '') + '.</span></div></div>')
      + '<div class="bk-grid"><section class="bk-card bk-book" id="bkBook" aria-label="Book a court">'
      + '<div class="bk-card-h"><h2>Book a court</h2><small>Open ' + fmtH(V.open_hour) + ' – ' + fmtH(V.close_hour) + ' · prices per hour</small></div>'
      + '<div class="bk-days" id="bkDays"></div>'
      + (bc.length > 1 ? '<div class="bk-courts" id="bkCourts"></div>' : '')
      + '<div class="bk-legend"><span><i class="f"></i>Available</span><span><i class="p"></i>Peak rate</span><span><i class="x"></i>Booked</span><span><i class="s"></i>Your pick</span></div>'
      + '<div class="bk-slots" id="bkSlots"></div>'
      + '<div class="bk-sum" id="bkSum"></div></section>'
      + '<aside class="bk-side">'
      + '<section class="bk-card" id="myWrap"><div class="bk-card-h"><h2>My bookings</h2></div><div id="myList"></div></section>'
      + locationCard()
      + '<section class="bk-card"><div class="bk-card-h"><h2>Rates</h2><small>' + (V.weekend_peak ? 'Peak ' + fmtRange(V.peak_from, V.peak_to - V.peak_from) + ' and weekends' : 'Peak ' + fmtRange(V.peak_from, V.peak_to - V.peak_from)) + '</small></div>'
      + '<table class="bk-rates"><thead><tr><th>Court</th><th>Off-peak</th><th>Peak</th></tr></thead><tbody>' + bc.map((c) => '<tr><td>' + esc(c.name) + '</td><td>' + peso(c.rate_off) + '</td><td>' + peso(c.rate_peak) + '</td></tr>').join('') + '</tbody></table></section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Good to know</h2></div><ul class="bk-info">'
      + '<li>' + IC.clock + '<span>Unpaid requests are held for <b>30 minutes</b>.</span></li>'
      + '<li>' + IC.x + '<span>' + (V.cancel_hours ? 'Cancel online up to <b>' + V.cancel_hours + ' hours</b> before your time. Refunds are handled by the venue.' : 'Contact the venue to cancel.') + '</span></li>'
      + '<li>' + IC.card + '<span>Pay the venue by QR' + (V.allow_court_pay ? ' or at the court' : '') + '.</span></li></ul>'
      + (V.rules ? '<div class="bk-rules">' + esc(V.rules).replace(/\n/g, '<br>') + '</div>' : '') + '</section>'
      + '</aside></div>';
    // carousel
    if (photos.length > 1) {
      let i = 0; const show = (n) => { i = (n + photos.length) % photos.length; document.querySelectorAll('#bkCar img').forEach((x, k) => x.classList.toggle('on', k === i)); document.querySelectorAll('.bk-dots button').forEach((x, k) => x.classList.toggle('on', k === i)); };
      document.querySelector('.bk-dots').onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) { show(+b.dataset.i); clearInterval(renderVenue.t); } };
      clearInterval(renderVenue.t); renderVenue.t = setInterval(() => show(i + 1), 5000);
    }
    paintDays(); paintCourts(); paintSlots(); paintSocial();
    $('bkChat').onclick = openChat;
    $('bkFollow').onclick = toggleFollow;
  }
  function paintDays() {
    const today = manilaNow().day; let h = '';
    for (let i = 0; i < 21; i++) { const d = addDays(today, i); h += '<button type="button" data-d="' + d + '" class="' + (d === day ? 'on' : '') + (isWeekend(d) ? ' we' : '') + '"><small>' + (i === 0 ? 'Today' : i === 1 ? 'Tmrw' : dayLabel(d, { weekday: 'short' })) + '</small><b>' + dayLabel(d, { day: 'numeric' }) + '</b><small>' + dayLabel(d, { month: 'short' }) + '</small></button>'; }
    $('bkDays').innerHTML = h;
    $('bkDays').onclick = async (e) => { const b = e.target.closest('[data-d]'); if (!b || b.dataset.d === day) return; day = b.dataset.d; sel = null; paintDays(); await loadBusy(); };
    const on = $('bkDays').querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' });
  }
  function paintCourts() {
    const el = $('bkCourts'); if (!el) return;
    el.innerHTML = bookableCourts().map((c) => '<button type="button" data-c="' + c.id + '" class="' + (c.id === courtId ? 'on' : '') + '">' + esc(c.name) + '</button>').join('');
    el.onclick = (e) => { const b = e.target.closest('[data-c]'); if (!b) return; courtId = Number(b.dataset.c); sel = null; paintCourts(); paintSlots(); };
  }
  async function loadBusy() {
    if (!V) return;
    const { data } = await sb.rpc('dk_venue_busy', { p_venue: V.id, p_day: day });
    busy = data || []; paintSlots();
  }
  function slotState(c, h) {
    const now = manilaNow();
    if (day === now.day && h <= now.hour) return 'past';
    const b = busy.find((x) => x.court === c.id && h >= x.start && h < x.start + x.hours);
    if (b) return b.mine ? 'mine' : b.held ? 'held' : 'taken';
    return 'free';
  }
  function paintSlots() {
    const el = $('bkSlots'); if (!el) return;
    const c = courts.find((x) => x.id === courtId), live = isLive(V);
    if (!c) { el.innerHTML = '<div class="bk-empty sm">No courts are open for booking yet.</div>'; paintSum(); return; }
    let h = '';
    for (let t = V.open_hour; t < V.close_hour; t++) {
      const s = slotState(c, t), inSel = sel && t >= sel.start && t < sel.start + sel.hours, pk = rateAt(c, day, t) === c.rate_peak && c.rate_peak !== c.rate_off;
      const dis = !live || s !== 'free';
      h += '<button type="button" class="bk-slot ' + s + (inSel ? ' sel' : '') + (pk ? ' peak' : '') + '" data-h="' + t + '"' + (dis ? ' disabled' : '') + '><b>' + fmtSlot(t) + '</b><small>' + (s === 'free' ? peso(rateAt(c, day, t)) : s === 'past' ? '—' : s === 'mine' ? 'Yours' : s === 'held' ? 'On hold' : 'Booked') + '</small></button>';
    }
    el.innerHTML = h;
    el.onclick = (e) => {
      const b = e.target.closest('[data-h]'); if (!b || b.disabled) return;
      const t = Number(b.dataset.h);
      if (sel && t >= sel.start && t < sel.start + sel.hours) { if (t === sel.start + sel.hours - 1 && sel.hours > 1) sel.hours--; else if (t === sel.start && sel.hours > 1) { sel.start++; sel.hours--; } else sel = null; }
      else if (sel && (t === sel.start + sel.hours || t === sel.start - 1) && sel.hours < 6) { if (t < sel.start) sel.start = t; sel.hours++; }
      else sel = { start: t, hours: 1 };
      paintSlots();
    };
    paintSum();
  }
  function paintSum() {
    const el = $('bkSum'); if (!el) return;
    const c = courts.find((x) => x.id === courtId);
    if (!sel || !c) { el.innerHTML = '<span class="bk-hint">' + (isLive(V) ? 'Tap an hour block — tap the next blocks to book longer (up to 6 hours).' : 'Online booking is paused.') + '</span>'; el.classList.remove('on'); return; }
    el.classList.add('on');
    el.innerHTML = '<div class="bk-sum-t"><b>' + esc(c.name) + ' · ' + dayLabel(day, { weekday: 'short', month: 'short', day: 'numeric' }) + '</b><span>' + fmtRange(sel.start, sel.hours) + ' · ' + sel.hours + ' hour' + (sel.hours > 1 ? 's' : '') + '</span></div><div class="bk-sum-p">' + peso(price(c, day, sel.start, sel.hours)) + '</div><button type="button" class="bk-btn" id="bkGo">Continue</button>';
    $('bkGo').onclick = openCheckout;
  }

  /* ---------- location: Google map + directions ---------- */
  function directionsUrl() {
    if (V.lat != null && V.lng != null) return 'https://www.google.com/maps/dir/?api=1&destination=' + V.lat + ',' + V.lng;
    if (V.map_url) return V.map_url;
    if (V.address) return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(V.name + ', ' + V.address);
    return '';
  }
  function locationCard() {
    const q = V.lat != null && V.lng != null ? V.lat + ',' + V.lng : V.address ? V.name + ', ' + V.address : '';
    if (!q) return '';
    return '<section class="bk-card bk-loc"><div class="bk-card-h"><h2>Location</h2></div>'
      + '<div class="bk-map"><iframe title="Map of ' + esc(V.name) + '" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://maps.google.com/maps?q=' + encodeURIComponent(q) + '&z=16&output=embed"></iframe></div>'
      + (V.address ? '<p class="bk-loc-a">' + IC.pin + '<span>' + esc(V.address) + '</span></p>' : '')
      + '<a class="bk-btn wide" href="' + esc(directionsUrl()) + '" target="_blank" rel="noopener">' + IC.nav + 'Get directions</a></section>';
  }

  /* ---------- followers + chat (DinkyKong accounts) ---------- */
  async function loadSocial() {
    if (!V) return;
    const tasks = [sb.from('dk_venue_follows').select('member_id', { count: 'exact', head: true }).eq('venue_id', V.id)];
    if (me) tasks.push(sb.from('dk_members').select('id,name,handle,avatar_url').eq('id', me.id).maybeSingle(), sb.from('dk_venue_follows').select('member_id').eq('venue_id', V.id).eq('member_id', me.id).maybeSingle(),
      sb.from('dk_venue_msgs').select('id', { count: 'exact', head: true }).eq('venue_id', V.id).eq('customer', me.id).eq('from_venue', true).is('read_at', null));
    const r = await Promise.all(tasks);
    fCount = r[0].count || 0;
    member = me && r[1] ? r[1].data : null; following = !!(me && r[2] && r[2].data); chatUnread = me && r[3] ? r[3].count || 0 : 0;
    paintSocial(); listenChat();
  }
  function paintSocial() {
    const fc = $('bkFc'), fb = $('bkFollow'), n = $('bkChatN');
    if (fc) fc.innerHTML = '<b>' + fCount.toLocaleString('en-PH') + '</b> follower' + (fCount === 1 ? '' : 's');
    if (fb) { fb.classList.toggle('on', following); fb.innerHTML = (following ? IC.check + '<span>Following</span>' : IC.plus + '<span>Follow</span>'); }
    if (n) { n.textContent = chatUnread > 9 ? '9+' : chatUnread; n.classList.toggle('hidden', !chatUnread); }
  }
  function needSignIn(step, why) {
    modal.classList.remove('hidden'); sheet.dataset.step = step;
    sheet.innerHTML = '<div class="bk-sh-h"><h3>Sign in to continue</h3><button type="button" class="bk-x" data-close aria-label="Close">✕</button></div><div class="bk-signin"><p>' + why + '</p><div id="bkGis"></div><button type="button" class="bk-btn wide" id="bkSignIn">Continue with Google</button></div>';
    PBAuth.mountGoogleButton($('bkGis')).then((ok) => { if (ok) $('bkSignIn').classList.add('hidden'); });
    $('bkSignIn').onclick = () => PBAuth.signIn(location.pathname + (step === 'signin-chat' ? '?chat=1' : location.search));
  }
  // Following and chatting use your DinkyKong player profile: create a simple one on the spot if you don't have it yet.
  function needProfile(next) {
    modal.classList.remove('hidden'); sheet.dataset.step = 'profile';
    const nm = (PBAuth.profile && PBAuth.profile.full_name) || (me.email || '').split('@')[0];
    sheet.innerHTML = '<div class="bk-sh-h"><h3>Create your DinkyKong profile</h3><button type="button" class="bk-x" data-close aria-label="Close">✕</button></div>'
      + '<form class="bk-form" id="bkPf"><p class="bk-muted">Follow courts and chat with venues using your free DinkyKong player profile. Your name and photo are public on dinkykong.pro.</p>'
      + '<label class="bk-f"><span>Your name</span><input id="bkPfName" maxlength="40" required value="' + esc(nm) + '"></label>'
      + '<button type="submit" class="bk-btn wide" id="bkPfGo">Create profile & continue</button><p class="bk-fine">You can add a photo, username and bio later on <a href="/" target="_blank" rel="noopener">dinkykong.pro</a>.</p></form>';
    $('bkPf').onsubmit = async (e) => {
      e.preventDefault(); const name = $('bkPfName').value.trim(); if (!name) return;
      $('bkPfGo').disabled = true;
      const base = (name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'player').slice(0, 14);
      let r = null;
      for (let i = 0; i < 3; i++) {
        r = await sb.from('dk_members').insert({ id: me.id, name, handle: base + '_' + Math.floor(1000 + Math.random() * 9000), avatar_url: (PBAuth.profile && PBAuth.profile.avatar_url) || null }).select('id,name,handle,avatar_url').single();
        if (!r.error || !/handle/.test(r.error.message)) break;
      }
      if (r.error) { $('bkPfGo').disabled = false; return toast(errMsg(r.error)); }
      member = r.data; closeModal(); toast('Welcome to DinkyKong!'); next();
    };
  }
  async function toggleFollow() {
    if (!me) return needSignIn('signin-follow', 'Sign in with Google to follow ' + esc(V.name) + ' and see their updates.');
    if (!member) return needProfile(toggleFollow);
    const b = $('bkFollow'); b.disabled = true;
    const { error } = following ? await sb.from('dk_venue_follows').delete().eq('venue_id', V.id).eq('member_id', me.id) : await sb.from('dk_venue_follows').insert({ venue_id: V.id, member_id: me.id });
    b.disabled = false;
    if (error && !/duplicate/.test(error.message)) return toast(errMsg(error));
    following = !following; fCount = Math.max(0, fCount + (following ? 1 : -1)); paintSocial();
    toast(following ? 'You follow ' + V.name : 'Unfollowed');
  }
  function listenChat() {
    if (chatCh) { try { sb.removeChannel(chatCh); } catch (e) {} chatCh = null; }
    if (!me || !V) return;
    chatCh = sb.channel('vchat-' + V.id + '-' + me.id).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'dk_venue_msgs', filter: 'customer=eq.' + me.id }, (p) => {
      const m = p.new; if (!m || m.venue_id !== V.id) return;
      if (sheet.dataset.step === 'chat') { if (!chatMsgs.some((x) => x.id === m.id)) { chatMsgs.push(m); paintChat(); } if (m.from_venue) sb.rpc('dk_venue_msg_read', { p_venue: V.id }); }
      else if (m.from_venue) { chatUnread++; paintSocial(); toast('New message from ' + V.name); }
    }).subscribe();
  }
  const tm = (d) => new Date(d).toLocaleString('en-PH', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  async function openChat() {
    if (!me) return needSignIn('signin-chat', 'Sign in with Google to chat with ' + esc(V.name) + '. Replies show up right here.');
    if (!member) return needProfile(openChat);
    modal.classList.remove('hidden'); sheet.dataset.step = 'chat';
    sheet.innerHTML = '<div class="bk-sh-h bk-ch-h">' + (V.logo_url ? '<img src="' + esc(V.logo_url) + '" alt="">' : '') + '<div><h3>' + esc(V.name) + (V.verified ? VB : '') + '</h3><small>Chat with the venue · replies show up here</small></div><button type="button" class="bk-x" data-close aria-label="Close">✕</button></div>'
      + '<div class="bk-chat" id="bkMsgs"><div class="bk-loading"><span></span></div></div>'
      + '<form class="bk-chat-f" id="bkChatF"><textarea id="bkChatIn" rows="1" maxlength="1000" placeholder="Write a message…" aria-label="Message"></textarea><button class="bk-btn" id="bkChatGo" aria-label="Send">' + IC.send + '</button></form>';
    const inp = $('bkChatIn');
    inp.oninput = () => { inp.style.height = 'auto'; inp.style.height = Math.min(120, inp.scrollHeight) + 'px'; };
    inp.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('bkChatF').requestSubmit(); } };
    $('bkChatF').onsubmit = async (e) => {
      e.preventDefault(); const t = inp.value.trim(); if (!t) return;
      $('bkChatGo').disabled = true;
      const { data, error } = await sb.rpc('dk_venue_msg_send', { p_venue: V.id, p_body: t });
      $('bkChatGo').disabled = false;
      if (error) return toast(errMsg(error));
      inp.value = ''; inp.style.height = 'auto';
      if (data && !chatMsgs.some((x) => x.id === data.id)) { chatMsgs.push(data); paintChat(); }
    };
    const { data } = await sb.from('dk_venue_msgs').select('id,from_venue,body,created_at').eq('venue_id', V.id).eq('customer', me.id).order('created_at', { ascending: false }).limit(200);
    chatMsgs = (data || []).reverse(); paintChat();
    if (chatUnread) { sb.rpc('dk_venue_msg_read', { p_venue: V.id }); chatUnread = 0; paintSocial(); }
    if (!matchMedia('(pointer: coarse)').matches) inp.focus();
  }
  function paintChat() {
    const el = $('bkMsgs'); if (!el) return;
    if (!chatMsgs.length) {
      el.innerHTML = '<div class="bk-chat-empty"><b>Ask ' + esc(V.name) + ' anything</b><span>Court availability, events, paddle rental, group bookings…</span><div>'
        + ['Is a court free tonight?', 'Do you rent paddles?', 'Can we book for a group event?'].map((q) => '<button type="button" data-q="' + esc(q) + '">' + esc(q) + '</button>').join('') + '</div></div>';
      el.querySelectorAll('[data-q]').forEach((b) => { b.onclick = () => { $('bkChatIn').value = b.dataset.q; $('bkChatIn').focus(); }; });
      return;
    }
    let last = 0;
    el.innerHTML = chatMsgs.map((m) => { const t = new Date(m.created_at).getTime(), gap = t - last > 15 * 60e3; last = t; return (gap ? '<div class="bk-chat-t">' + tm(m.created_at) + '</div>' : '') + '<div class="bk-msg ' + (m.from_venue ? 'them' : 'me') + '">' + esc(m.body).replace(/\n/g, '<br>') + '</div>'; }).join('');
    el.scrollTop = el.scrollHeight;
  }

  /* ---------- checkout ---------- */
  const modal = $('bkModal'), sheet = $('bkSheet');
  function closeModal() { modal.classList.add('hidden'); sheet.dataset.step = ''; }
  modal.addEventListener('click', (e) => { if (e.target === modal || e.target.closest('[data-close]')) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.classList.contains('hidden')) closeModal(); });
  let proofUrl = null;
  function openCheckout() {
    const c = courts.find((x) => x.id === courtId); if (!sel || !c) return;
    modal.classList.remove('hidden');
    const head = '<div class="bk-sh-h"><h3>Confirm your booking</h3><button type="button" class="bk-x" data-close aria-label="Close">✕</button></div>'
      + '<div class="bk-sh-sum"><div><b>' + esc(c.name) + '</b><span>' + dayLabel(day, { weekday: 'long', month: 'long', day: 'numeric' }) + '</span><span>' + fmtRange(sel.start, sel.hours) + ' (' + sel.hours + ' h)</span></div><strong>' + peso(price(c, day, sel.start, sel.hours)) + '</strong></div>';
    if (!me) {
      sheet.dataset.step = 'signin';
      sheet.innerHTML = head + '<div class="bk-signin"><p>Sign in with Google to book. Your bookings and receipts stay in your DinkyKong account.</p><div id="bkGis"></div><button type="button" class="bk-btn wide" id="bkSignIn">Continue with Google</button></div>';
      PBAuth.mountGoogleButton($('bkGis')).then((ok) => { if (ok) $('bkSignIn').classList.add('hidden'); });
      $('bkSignIn').onclick = () => PBAuth.signIn(location.pathname + location.search);
      return;
    }
    sheet.dataset.step = 'form'; proofUrl = null;
    let phone = ''; try { phone = localStorage.getItem('dk.phone') || ''; } catch (e) {}
    const total = price(c, day, sel.start, sel.hours);
    sheet.innerHTML = head + '<form id="bkForm" class="bk-form" autocomplete="on">'
      + '<label class="bk-f"><span>Mobile number</span><input id="bkPhone" type="tel" inputmode="tel" required maxlength="30" placeholder="09XX XXX XXXX" value="' + esc(phone) + '"></label>'
      + '<fieldset class="bk-pay"><legend>Payment</legend>'
      + '<label class="bk-po"><input type="radio" name="pay" value="qr" checked><span><b>Pay now with QR</b><small>GCash / InstaPay to the venue, then send the reference</small></span></label>'
      + (V.allow_court_pay ? '<label class="bk-po"><input type="radio" name="pay" value="court"><span><b>Pay at the court</b><small>Held 30 min until the venue confirms</small></span></label>' : '')
      + '</fieldset>'
      + '<div class="bk-qr" id="bkQr">' + (V.pay_qr_url ? '<img src="' + esc(V.pay_qr_url) + '" alt="Venue payment QR">' : '<div class="bk-qr-none">The venue has not added a QR yet. Ask them for payment details' + (V.phone ? ' at ' + esc(V.phone) : '') + '.</div>')
      + '<div class="bk-qr-t"><small>Send exactly</small><b>' + peso(total) + '</b>' + (V.pay_name ? '<span>' + esc(V.pay_name) + '</span>' : '') + (V.pay_number ? '<span>' + esc(V.pay_number) + '</span>' : '') + '</div>'
      + '<label class="bk-f"><span>Reference number</span><input id="bkRef" maxlength="40" placeholder="From your GCash / bank receipt" inputmode="numeric"></label>'
      + '<button type="button" class="bk-up" id="bkProof">' + IC.img + '<span>Attach receipt screenshot (optional)</span></button></div>'
      + '<label class="bk-f"><span>Note to the venue (optional)</span><input id="bkNote" maxlength="200" placeholder="e.g. 4 players, need paddles"></label>'
      + '<button type="submit" class="bk-btn wide" id="bkSubmit">Send booking request</button>'
      + '<p class="bk-fine">The venue confirms your booking. Payment goes straight to the venue — DinkyKong does not handle your money.</p></form>';
    const syncPay = () => { const v = (sheet.querySelector('input[name="pay"]:checked') || {}).value; $('bkQr').classList.toggle('hidden', v !== 'qr'); };
    sheet.querySelectorAll('input[name="pay"]').forEach((r) => r.onchange = syncPay); syncPay();
    $('bkProof').onclick = async () => {
      try { const u = await PBMedia.pickAndUpload(sb, me.id, 'receipt', { max: 1400 }); if (u) { proofUrl = u; $('bkProof').classList.add('done'); $('bkProof').querySelector('span').textContent = 'Receipt attached ✓'; } }
      catch (e) { toast(e.message === 'Pick a photo' ? e.message : 'Could not upload the receipt'); }
    };
    $('bkForm').onsubmit = async (e) => {
      e.preventDefault();
      const method = (sheet.querySelector('input[name="pay"]:checked') || {}).value || 'qr';
      const ph = $('bkPhone').value.trim(); try { localStorage.setItem('dk.phone', ph); } catch (x) {}
      $('bkSubmit').disabled = true; $('bkSubmit').textContent = 'Sending…';
      const { data, error } = await sb.rpc('dk_book', { p_court: c.id, p_day: day, p_start: sel.start, p_hours: sel.hours, p_method: method, p_phone: ph, p_ref: method === 'qr' ? $('bkRef').value.trim() : null, p_proof: method === 'qr' ? proofUrl : null, p_note: $('bkNote').value.trim() });
      if (error) { $('bkSubmit').disabled = false; $('bkSubmit').textContent = 'Send booking request'; toast(errMsg(error)); if (/SLOT_TAKEN|BAD_TIME/.test(error.message)) { sel = null; loadBusy(); } return; }
      sheet.dataset.step = 'done';
      sheet.innerHTML = '<div class="bk-done"><div class="bk-done-ic">✓</div><h3>Request sent</h3><p>' + (data.status === 'paid' ? 'Your payment details went to ' + esc(V.name) + '. They will confirm your booking shortly.' : method === 'court' ? 'Your slot is held for 30 minutes. ' + esc(V.name) + ' will confirm — pay at the court.' : 'Your slot is held for 30 minutes. Send the payment and add the reference under My bookings.') + '</p>'
        + '<div class="bk-sh-sum"><div><b>' + esc(c.name) + '</b><span>' + dayLabel(day, { weekday: 'long', month: 'long', day: 'numeric' }) + '</span><span>' + fmtRange(sel.start, sel.hours) + '</span></div><strong>' + peso(data.amount) + '</strong></div>'
        + '<button type="button" class="bk-btn wide" data-close>Done</button></div>';
      sel = null; loadBusy(); loadMine();
    };
  }

  /* ---------- my bookings at this venue ---------- */
  const ST = { pending: ['Waiting for payment', 'w'], paid: ['Payment sent · awaiting approval', 'p'], approved: ['Confirmed', 'ok'], declined: ['Declined', 'no'], cancelled: ['Cancelled', 'no'], expired: ['Expired', 'no'] };
  async function loadMine() {
    const el = $('myList'); if (!el) return;
    if (!me) { el.innerHTML = '<p class="bk-muted">Sign in to see your bookings here.</p>'; return; }
    const { data } = await sb.from('dk_bookings').select('id,court_id,day,start_hour,hours,amount,method,status,expires_at,owner_note,pay_ref').eq('venue_id', V.id).eq('customer', me.id).gte('day', addDays(manilaNow().day, -14)).order('day', { ascending: false }).order('start_hour', { ascending: false }).limit(20);
    mine = data || [];
    el.innerHTML = mine.length ? mine.map((b) => {
      const c = courts.find((x) => x.id === b.court_id) || {}, s = ST[b.status] || [b.status, ''];
      const starts = new Date(b.day + 'T' + String(b.start_hour).padStart(2, '0') + ':00:00+08:00');
      const canCancel = ['pending', 'paid'].includes(b.status) || (b.status === 'approved' && starts - Date.now() >= V.cancel_hours * 3600e3);
      const exp = b.status === 'pending' && b.expires_at ? Math.max(0, Math.round((new Date(b.expires_at) - Date.now()) / 60000)) : null;
      return '<div class="bk-mb"><div class="bk-mb-t"><b>' + esc(c.name || 'Court') + ' · ' + dayLabel(b.day, { weekday: 'short', month: 'short', day: 'numeric' }) + '</b><span>' + fmtRange(b.start_hour, b.hours) + ' · ' + peso(b.amount) + (b.method === 'court' ? ' · pay at court' : '') + '</span>'
        + '<em class="st ' + s[1] + '">' + s[0] + (exp != null ? ' · ' + exp + ' min left' : '') + '</em>' + (b.owner_note ? '<small>Venue: ' + esc(b.owner_note) + '</small>' : '') + '</div>'
        + '<div class="bk-mb-a">' + (b.status === 'pending' && b.method === 'qr' ? '<button type="button" class="bk-btn sm" data-paid="' + b.id + '">I’ve paid</button>' : '') + (canCancel ? '<button type="button" class="bk-btn sm ghost" data-cancel="' + b.id + '">Cancel</button>' : '') + '</div></div>';
    }).join('') : '<p class="bk-muted">No bookings here yet.</p>';
    el.onclick = async (e) => {
      const x = e.target.closest('[data-cancel],[data-paid]'); if (!x) return;
      if (x.dataset.cancel) {
        if (!confirm('Cancel this booking?' + (V.cancel_hours ? ' Refunds are handled by the venue.' : ''))) return;
        const { error } = await sb.rpc('dk_booking_cancel', { p_id: Number(x.dataset.cancel) });
        toast(error ? errMsg(error) : 'Booking cancelled'); loadMine(); loadBusy(); return;
      }
      payLater(Number(x.dataset.paid));
    };
  }
  function payLater(id) {
    const b = mine.find((x) => x.id === id); if (!b) return;
    modal.classList.remove('hidden'); sheet.dataset.step = 'pay'; proofUrl = null;
    sheet.innerHTML = '<div class="bk-sh-h"><h3>Send your payment</h3><button type="button" class="bk-x" data-close aria-label="Close">✕</button></div>'
      + '<form class="bk-form" id="bkPayForm"><div class="bk-qr">' + (V.pay_qr_url ? '<img src="' + esc(V.pay_qr_url) + '" alt="Venue payment QR">' : '') + '<div class="bk-qr-t"><small>Send exactly</small><b>' + peso(b.amount) + '</b>' + (V.pay_name ? '<span>' + esc(V.pay_name) + '</span>' : '') + (V.pay_number ? '<span>' + esc(V.pay_number) + '</span>' : '') + '</div>'
      + '<label class="bk-f"><span>Reference number</span><input id="bkRef2" maxlength="40" required inputmode="numeric"></label><button type="button" class="bk-up" id="bkProof2">' + IC.img + '<span>Attach receipt screenshot (optional)</span></button></div>'
      + '<button type="submit" class="bk-btn wide">Send to the venue</button></form>';
    $('bkProof2').onclick = async () => { try { const u = await PBMedia.pickAndUpload(sb, me.id, 'receipt', { max: 1400 }); if (u) { proofUrl = u; $('bkProof2').classList.add('done'); $('bkProof2').querySelector('span').textContent = 'Receipt attached ✓'; } } catch (e) { toast('Could not upload the receipt'); } };
    $('bkPayForm').onsubmit = async (e) => {
      e.preventDefault();
      const { error } = await sb.rpc('dk_booking_pay', { p_id: id, p_ref: $('bkRef2').value.trim(), p_proof: proofUrl });
      if (error) { toast(errMsg(error)); return; }
      closeModal(); toast('Payment sent — the venue will confirm'); loadMine(); loadBusy();
    };
  }

  const svg = (d) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  const IC = {
    phone: svg('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>'),
    pin: svg('<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'),
    chat: svg('<path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.7A8.5 8.5 0 1 1 21 11.5z"/>'),
    fb: svg('<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>'),
    info: svg('<circle cx="12" cy="12" r="10"/><path d="M12 8v5M12 16h.01"/>'),
    clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    x: svg('<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>'),
    card: svg('<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>'),
    img: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="m21 17-5-5-8 7"/>'),
    nav: svg('<path d="m3 11 19-9-9 19-2-8-8-2z"/>'),
    msgr: svg('<path d="M12 2C6.4 2 2 6.1 2 11.4c0 2.9 1.4 5.4 3.6 7.1V22l3.3-1.8c1 .3 2 .4 3.1.4 5.6 0 10-4.1 10-9.4S17.6 2 12 2z"/><path d="m7 13.5 3.2-3.4 2.6 2.4 4.2-3.9"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    check: svg('<path d="M20 6 9 17l-5-5"/>'),
    send: svg('<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>')
  };
  const VB = '<svg class="vb" viewBox="0 0 24 24" aria-label="Verified"><path fill="#22d3ee" d="M12 1.8l2.4 1.9 3-.3 1.1 2.8 2.8 1.1-.3 3 1.9 2.4-1.9 2.4.3 3-2.8 1.1-1.1 2.8-3-.3L12 22.2l-2.4-1.9-3 .3-1.1-2.8-2.8-1.1.3-3L1.1 12 3 9.6l-.3-3 2.8-1.1 1.1-2.8 3 .3z"/><path d="m8 12.2 2.6 2.6L16.2 9" fill="none" stroke="#06110a" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
})();
