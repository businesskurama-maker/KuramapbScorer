/* DinkyKong Court Booking — owner & staff dashboard (venue.html).
 * Owner: set up the venue, edit the public page, manage courts & rates, approve bookings, block times / walk-ins,
 * see sales, pay the monthly ₱188-per-court subscription by InstaPay QR, add up to 2 staff, turn on phone alerts.
 * Staff: bookings, calendar and alerts only. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const peso = (n) => '₱' + Number(n || 0).toLocaleString('en-PH');
  const fmtH = (h) => { h = ((h % 24) + 24) % 24; const s = h % 12 || 12; return s + (h < 12 ? ' AM' : ' PM'); };
  const fmtRange = (a, n) => fmtH(a) + ' – ' + fmtH(a + n);
  const fmtSlot = (h) => { const a = fmtH(h), b = fmtH(h + 1); return a.slice(-2) === b.slice(-2) ? a.slice(0, -3) + '–' + b : a + '–' + b; };
  const TZ = 'Asia/Manila';
  const manilaNow = () => { const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date()); const g = (t) => p.find((x) => x.type === t).value; return { day: g('year') + '-' + g('month') + '-' + g('day'), hour: Number(g('hour')) % 24 }; };
  const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const dayLabel = (iso, opt) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-PH', Object.assign({ timeZone: 'UTC' }, opt || { weekday: 'short', month: 'short', day: 'numeric' }));
  const dateLabel = (ts) => new Date(ts).toLocaleDateString('en-PH', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' });
  const isWeekend = (iso) => { const w = new Date(iso + 'T00:00:00Z').getUTCDay(); return w === 0 || w === 6; };
  const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '');
  const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;
  const ORIGIN = 'https://dinkykong.pro';
  function toast(t) { const e = $('bkToast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 3400); }
  const ERR = {
    SLOT_TAKEN: 'That time is already booked', BAD_TIME: 'Check the time', NOT_ALLOWED: 'You can’t change that', ALREADY_DECIDED: 'Someone already answered this booking',
    BAD_REF: 'Enter the last 6 digits of the reference number', ALREADY_PENDING: 'Your last payment is still being checked', TOO_MANY_COURTS: 'Up to 30 courts per venue',
    TOO_MANY_STAFF: 'Up to 2 staff per venue', NOTHING_DUE: 'Nothing to pay right now', IS_OWNER: 'You are already the owner', BAD_AMOUNT: 'Check the amount', dk_venues_slug_key: 'That link is already taken — try another',
    duplicate: 'That one already exists', BAD_IMAGE: 'Upload the photo again', CONFIRM_SLUG: 'Type your page link name exactly to confirm', NO_COURT: 'That court was removed'
  };
  const errMsg = (e) => { const m = String((e && (e.message || e.details)) || e || ''); const k = Object.keys(ERR).find((x) => m.includes(x)); return k ? ERR[k] : 'Something went wrong — check the internet connection'; };
  const svg = (d) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  const IC = {
    inbox: svg('<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z"/>'),
    cal: svg('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),
    chart: svg('<path d="M3 3v18h18"/><path d="M7 15v3M12 10v8M17 6v12"/>'),
    page: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
    card: svg('<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>'),
    team: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.6c1.9.7 3.1 2.5 3.5 5.4"/>'),
    share: svg('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>'),
    bell: svg('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>'),
    phone: svg('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>'),
    img: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="m21 17-5-5-8 7"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    x: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
    left: svg('<path d="m15 18-6-6 6-6"/>'), right: svg('<path d="m9 18 6-6-6-6"/>'),
    chat: svg('<path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.7A8.5 8.5 0 1 1 21 11.5z"/>'),
    send: svg('<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>'),
    pin: svg('<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'),
    loc: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7"/>'),
    copy: svg('<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'),
    ext: svg('<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3"/>')
  };
  const VB = '<svg class="vb" viewBox="0 0 24 24" aria-label="Verified"><path fill="#22d3ee" d="M12 1.8l2.4 1.9 3-.3 1.1 2.8 2.8 1.1-.3 3 1.9 2.4-1.9 2.4.3 3-2.8 1.1-1.1 2.8-3-.3L12 22.2l-2.4-1.9-3 .3-1.1-2.8-2.8-1.1.3-3L1.1 12 3 9.6l-.3-3 2.8-1.1 1.1-2.8 3 .3z"/><path d="m8 12.2 2.6 2.6L16.2 9" fill="none" stroke="#06110a" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ST = { pending: ['Waiting for payment', 'w'], paid: ['Payment sent', 'p'], approved: ['Confirmed', 'ok'], declined: ['Declined', 'no'], cancelled: ['Cancelled', 'no'], expired: ['Expired', 'no'], blocked: ['Blocked', ''] };
  const ACTIVE = ['pending', 'paid', 'approved', 'blocked'];

  let sb = null, me = null, V = null, role = null, courts = [], view = 'book', bookFilter = 'review', calDay = null, salesMonth = null, rt = null, lastPend = -1, chatWith = null, chatMsgs = [], chatThreads = [];

  /* ---------- boot ---------- */
  (async () => {
    try { await PBAuth.init(); } catch (e) { main('<div class="bk-empty"><b>You’re offline</b><p>Court Booking needs an internet connection.</p></div>'); return; }
    sb = PBAuth.client; me = PBAuth.user;
    PBAuth.onChange(() => { const was = me && me.id; me = PBAuth.user; if ((me && me.id) !== was) start(); });
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    start();
  })();
  function main(h) { $('vnMain').innerHTML = h; }

  async function start() {
    calDay = manilaNow().day; salesMonth = calDay.slice(0, 7);
    if (!me) return signInScreen();
    main('<div class="bk-loading"><span></span>Loading…</div>');
    let { data: v } = await sb.from('dk_venues').select('*').eq('owner', me.id).maybeSingle();
    role = v ? 'owner' : null;
    if (!v) {
      const { data: st } = await sb.from('dk_venue_staff').select('venue_id').eq('member_id', me.id).limit(1);
      if (st && st.length) { const r = await sb.from('dk_venues').select('*').eq('id', st[0].venue_id).maybeSingle(); v = r.data; role = v ? 'staff' : null; }
    }
    if (!v) return setupScreen();
    V = v; await loadCourts(); paintHead(); buildNav(); go(new URLSearchParams(location.search).get('tab') || 'book'); listen();
  }
  async function loadCourts() { const { data } = await sb.from('dk_venue_courts').select('*').eq('venue_id', V.id).order('sort').order('id'); courts = data || []; }
  const activeCourts = () => courts.filter((c) => c.active);
  const courtName = (id) => { const c = courts.find((x) => x.id === id); return c ? c.name : 'Court'; };

  /* ---------- signed out ---------- */
  function signInScreen() {
    $('vnNav').classList.add('hidden');
    main('<section class="vn-hero"><div class="vn-hero-t"><span class="vn-kicker">For court owners</span><h1>Your own court booking page.<br>Paid straight to you.</h1>'
      + '<p>Players pick a court and time on your branded page, pay you by QR or at the court, and you approve from your phone.</p>'
      + '<ul class="vn-ticks"><li>Your logo, photos, contact number, address and map</li><li>Peak and off-peak hourly rates per court</li><li>Approve bookings, block times, record walk-ins</li><li>Daily and monthly sales totals</li><li>Phone alerts for every new booking</li></ul>'
      + '<div class="vn-price"><b>₱188</b><span>per court, per month<br>unlimited bookings · 7-day free trial</span></div>'
      + '<div class="vn-signin"><div id="vnGis"></div><button class="bk-btn" id="vnSignIn" type="button">Sign in with Google</button></div></div>'
      + '<div class="vn-hero-art" aria-hidden="true">' + mockHtml() + '</div></section>');
    PBAuth.mountGoogleButton($('vnGis')).then((ok) => { if (ok) $('vnSignIn').classList.add('hidden'); });
    $('vnSignIn').onclick = () => PBAuth.signIn('/venue.html');
  }
  function mockHtml() {
    const s = ['f', 'x', 'f', 's', 's', 'f', 'x', 'f', 'f'];
    return '<div class="vn-mock"><div class="vn-mock-h"><i></i><b></b></div><div class="vn-mock-d">' + [1, 2, 3, 4, 5, 6].map((n, i) => '<span class="' + (i === 1 ? 'on' : '') + '"></span>').join('') + '</div>'
      + '<div class="vn-mock-s">' + s.map((k) => '<span class="' + k + '"></span>').join('') + '</div><div class="vn-mock-b"></div></div>';
  }

  /* ---------- first-time setup ---------- */
  async function setupScreen() {
    $('vnNav').classList.add('hidden');
    const { data: mem } = await sb.from('dk_members').select('id,name').eq('id', me.id).maybeSingle();
    if (!mem) {
      main('<div class="bk-empty"><b>Create your DinkyKong profile first</b><p>Court Booking is for registered DinkyKong members. Open Home, join the community, then come back here.</p><a class="bk-btn" href="/">Go to Home</a></div>');
      return;
    }
    main('<section class="bk-card vn-setup"><div class="vn-steps"><span class="on">1 · Venue</span><span>2 · Courts & rates</span></div>'
      + '<div class="bk-card-h"><h2>Set up your booking page</h2><small>7-day free trial — no payment needed today</small></div>'
      + '<form class="bk-form" id="suForm" autocomplete="off">'
      + '<label class="bk-f"><span>Venue name</span><input id="suName" maxlength="60" required placeholder="e.g. Sunrise Pickleball Courts"></label>'
      + '<label class="bk-f"><span>Your booking link</span><div class="vn-slug"><em>dinkykong.pro/book/</em><input id="suSlug" maxlength="30" required pattern="[a-z0-9][a-z0-9-]{1,28}[a-z0-9]" placeholder="sunrise"></div><small class="vn-help" id="suSlugMsg">Lowercase letters, numbers and dashes.</small></label>'
      + '<div class="vn-row2"><label class="bk-f"><span>Contact number</span><input id="suPhone" inputmode="tel" maxlength="20" required placeholder="0917 123 4567"></label>'
      + '<label class="bk-f"><span>Address</span><input id="suAddr" maxlength="160" required placeholder="Street, city"></label></div>'
      + '<div class="vn-row3"><label class="bk-f"><span>Number of courts</span><input id="suCourts" type="number" min="1" max="30" value="2" required></label>'
      + '<label class="bk-f"><span>Off-peak rate / hour</span><input id="suOff" type="number" min="0" max="100000" value="300" required></label>'
      + '<label class="bk-f"><span>Peak rate / hour</span><input id="suPeak" type="number" min="0" max="100000" value="400" required></label></div>'
      + '<div class="vn-row3"><label class="bk-f"><span>Opens</span>' + hourSel('suOpen', 6) + '</label><label class="bk-f"><span>Closes</span>' + hourSel('suClose', 22, true) + '</label>'
      + '<label class="bk-f"><span>Peak starts</span>' + hourSel('suPeakFrom', 17) + '</label></div>'
      + '<p class="bk-muted">You can add your logo, photos, payment QR, map and rules right after this. After the trial: <b>₱188 per court per month</b>, any number of bookings.</p>'
      + '<button class="bk-btn wide" id="suGo">Create my booking page</button></form></section>');
    let slugTouched = false;
    $('suName').oninput = () => { if (!slugTouched) { $('suSlug').value = slugify($('suName').value); checkSlug(); } };
    $('suSlug').oninput = () => { slugTouched = true; $('suSlug').value = $('suSlug').value.toLowerCase().replace(/[^a-z0-9-]/g, ''); checkSlug(); };
    $('suForm').onsubmit = async (e) => {
      e.preventDefault();
      const slug = $('suSlug').value.trim();
      if (!SLUG_RE.test(slug)) { toast('Your link needs 3–30 lowercase letters, numbers or dashes'); return; }
      const open = +$('suOpen').value, close = +$('suClose').value, pf = +$('suPeakFrom').value;
      if (close <= open) { toast('Closing time must be after opening time'); return; }
      const n = Math.max(1, Math.min(30, +$('suCourts').value || 1)), off = Math.max(0, +$('suOff').value || 0), peak = Math.max(0, +$('suPeak').value || 0);
      $('suGo').disabled = true;
      const { data: v, error } = await sb.from('dk_venues').insert({ owner: me.id, slug, name: $('suName').value.trim(), phone: $('suPhone').value.trim(), address: $('suAddr').value.trim(), open_hour: open, close_hour: close, peak_from: pf, peak_to: Math.max(pf + 1, close) }).select().single();
      if (error) { $('suGo').disabled = false; toast(errMsg(error)); return; }
      const rows = Array.from({ length: n }, (_, i) => ({ venue_id: v.id, name: 'Court ' + (i + 1), rate_off: off, rate_peak: peak, sort: i + 1, active: true }));
      const r = await sb.from('dk_venue_courts').insert(rows);
      if (r.error) toast(errMsg(r.error));
      toast('Your booking page is ready — 7-day free trial started');
      history.replaceState(null, '', '/venue.html?tab=page');
      start();
    };
  }
  let slugT = 0;
  function checkSlug() {
    clearTimeout(slugT); const s = $('suSlug').value, m = $('suSlugMsg');
    if (!SLUG_RE.test(s)) { m.textContent = 'Lowercase letters, numbers and dashes (3–30).'; m.className = 'vn-help'; return; }
    slugT = setTimeout(async () => {
      const { data } = await sb.from('dk_venues').select('id').eq('slug', s).maybeSingle();
      if ($('suSlug').value !== s) return;
      m.textContent = data ? 'Taken — try another link' : 'dinkykong.pro/book/' + s + ' is available';
      m.className = 'vn-help ' + (data ? 'bad' : 'ok');
    }, 350);
  }
  function hourSel(id, val, closing) {
    let o = '';
    for (let h = closing ? 1 : 0; h <= (closing ? 24 : 23); h++) o += '<option value="' + h + '"' + (h === val ? ' selected' : '') + '>' + (h === 24 ? '12 AM (midnight)' : fmtH(h)) + '</option>';
    return '<select id="' + id + '">' + o + '</select>';
  }

  /* ---------- header & nav ---------- */
  function status() {
    if (V.published === false) return { k: 'off', t: 'Offline · hidden from players' };
    const now = Date.now(), tr = new Date(V.trial_until).getTime(), pu = V.paid_until ? new Date(V.paid_until).getTime() : 0;
    if (pu > now) return { k: 'ok', t: 'Active until ' + dateLabel(pu) };
    if (tr > now) return { k: 'trial', t: 'Free trial · ' + Math.max(1, Math.ceil((tr - now) / 86400e3)) + ' day' + (Math.ceil((tr - now) / 86400e3) > 1 ? 's' : '') + ' left' };
    if (pu && pu + 2 * 86400e3 > now) return { k: 'grace', t: 'Grace period · pay by ' + dateLabel(pu + 2 * 86400e3) };
    return { k: 'off', t: 'Paused · booking closed' };
  }
  function paintHead() {
    $('vnTitle').innerHTML = esc(V.name) + (V.verified ? VB : ''); if (V.logo_url) $('vnLogo').src = V.logo_url;
    const s = status(), p = $('vnStatus'); p.textContent = s.t; p.className = 'vn-pill ' + s.k;
    $('vnView').href = '/book/' + V.slug; $('vnView').classList.remove('hidden');
    document.documentElement.style.setProperty('--brand', V.color || '#39ff14');
  }
  const TABS = [
    ['book', 'Bookings', IC.inbox, 1], ['chat', 'Chats', IC.chat, 1], ['cal', 'Calendar', IC.cal, 1], ['sales', 'Sales', IC.chart, 0],
    ['page', 'My page', IC.page, 0], ['bill', 'Billing', IC.card, 0], ['team', 'Share & team', IC.share, 1]
  ];
  function buildNav() {
    const n = $('vnNav'); n.classList.remove('hidden');
    n.innerHTML = TABS.filter((t) => role === 'owner' || t[3]).map((t) => '<button role="tab" data-v="' + t[0] + '">' + t[2] + '<span>' + t[1] + '</span>' + (t[0] === 'book' ? '<i class="vn-badge hidden" id="vnBadge">0</i>' : t[0] === 'chat' ? '<i class="vn-badge hidden" id="vnChatBadge">0</i>' : '') + '</button>').join('');
    n.querySelectorAll('button').forEach((b) => { b.onclick = () => go(b.dataset.v); });
    refreshBadge();
  }
  function go(v) {
    if (!TABS.some((t) => t[0] === v && (role === 'owner' || t[3]))) v = 'book';
    view = v; document.querySelectorAll('#vnNav button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    const u = new URL(location.href); u.searchParams.set('tab', v); history.replaceState(null, '', u.pathname + u.search);
    if (v !== 'chat') chatWith = null;
    ({ book: viewBookings, chat: viewChat, cal: viewCalendar, sales: viewSales, page: viewPage, bill: viewBilling, team: viewTeam })[v]();
    window.scrollTo({ top: 0 });
  }
  /* ---------- Chats with players ---------- */
  async function chatBadge() {
    const { count } = await sb.from('dk_venue_msgs').select('id', { count: 'exact', head: true }).eq('venue_id', V.id).eq('from_venue', false).is('read_at', null);
    const b = $('vnChatBadge'), n = count || 0; if (b) { b.textContent = n > 99 ? '99+' : n; b.classList.toggle('hidden', !n); }
  }
  function onMsg(m) {
    if (!m || m.venue_id !== V.id) return;
    if (view === 'chat' && chatWith === m.customer) { if (!chatMsgs.some((x) => x.id === m.id)) { chatMsgs.push(m); paintThread(); } if (!m.from_venue) sb.rpc('dk_venue_msg_read', { p_venue: V.id, p_customer: m.customer }); }
    if (!m.from_venue) { if (!(view === 'chat' && chatWith === m.customer)) chime(); chatBadge(); }
    if (view === 'chat') loadThreads();
  }
  const ago = (d) => { const m = Math.round((Date.now() - new Date(d)) / 60000); return m < 1 ? 'now' : m < 60 ? m + 'm' : m < 1440 ? Math.round(m / 60) + 'h' : new Date(d).toLocaleDateString('en-PH', { timeZone: TZ, month: 'short', day: 'numeric' }); };
  const avatar = (t) => t.avatar_url ? '<img src="' + esc(t.avatar_url) + '" alt="" referrerpolicy="no-referrer">' : '<i>' + esc((t.name || '?').trim().slice(0, 1).toUpperCase()) + '</i>';
  function viewChat() {
    const q = new URLSearchParams(location.search).get('c'); if (q && !chatWith) chatWith = q;
    main('<div class="vn-head"><div><h1>Chats</h1><p class="bk-muted">Players message you from your booking page with their DinkyKong account.</p></div></div>'
      + '<div class="vn-chat' + (chatWith ? ' open' : '') + '" id="chWrap"><aside class="vn-threads" id="chList"><div class="bk-loading"><span></span></div></aside>'
      + '<section class="vn-conv" id="chConv"></section></div>');
    loadThreads(); if (chatWith) openThread(chatWith); else paintConvEmpty();
  }
  function paintConvEmpty() { const c = $('chConv'); if (c) c.innerHTML = '<div class="bk-empty sm"><b>Pick a chat</b><p>New messages also ping your phone when alerts are on (Share & team).</p></div>'; }
  async function loadThreads() {
    const { data, error } = await sb.rpc('dk_venue_threads', { p_venue: V.id });
    const el = $('chList'); if (!el) return;
    if (error) { el.innerHTML = '<div class="bk-empty sm">Couldn’t load chats.</div>'; return; }
    chatThreads = data || [];
    el.innerHTML = chatThreads.length ? chatThreads.map((t) => '<button type="button" class="vn-th' + (t.customer === chatWith ? ' on' : '') + (t.unread ? ' new' : '') + '" data-c="' + t.customer + '"><span class="vn-av">' + avatar(t) + '</span>'
      + '<span class="vn-th-t"><b>' + esc(t.name) + '</b><small>' + (t.last_from_venue ? 'You: ' : '') + esc(t.last_body) + '</small></span><span class="vn-th-m"><small>' + ago(t.last_at) + '</small>' + (t.unread ? '<i>' + t.unread + '</i>' : '') + '</span></button>').join('')
      : '<div class="bk-empty sm"><b>No chats yet</b><p>Players tap <b>Chat</b> on your booking page to message you.</p></div>';
    el.querySelectorAll('[data-c]').forEach((b) => { b.onclick = () => openThread(b.dataset.c); });
  }
  async function openThread(c) {
    chatWith = c; $('chWrap').classList.add('open');
    document.querySelectorAll('.vn-th').forEach((b) => b.classList.toggle('on', b.dataset.c === c));
    const u = new URL(location.href); u.searchParams.set('c', c); history.replaceState(null, '', u.pathname + u.search);
    const t = chatThreads.find((x) => x.customer === c) || {};
    let who = t;
    if (!t.name) { const { data } = await sb.from('dk_members').select('name,handle,avatar_url').eq('id', c).maybeSingle(); who = data || { name: 'Player' }; }
    $('chConv').innerHTML = '<div class="vn-conv-h"><button type="button" class="bk-btn ghost sm vn-back" id="chBack" aria-label="Back to chats">' + IC.left + '</button><span class="vn-av">' + avatar(who) + '</span><div><b>' + esc(who.name) + '</b>' + (who.handle ? '<small>@' + esc(who.handle) + '</small>' : '') + '</div></div>'
      + '<div class="bk-chat" id="chMsgs"><div class="bk-loading"><span></span></div></div>'
      + '<form class="bk-chat-f" id="chForm"><textarea id="chIn" rows="1" maxlength="1000" placeholder="Reply as ' + esc(V.name) + '…" aria-label="Reply"></textarea><button class="bk-btn" id="chGo" aria-label="Send">' + IC.send + '</button></form>';
    $('chBack').onclick = () => { chatWith = null; $('chWrap').classList.remove('open'); const u2 = new URL(location.href); u2.searchParams.delete('c'); history.replaceState(null, '', u2.pathname + u2.search); paintConvEmpty(); loadThreads(); };
    const inp = $('chIn');
    inp.oninput = () => { inp.style.height = 'auto'; inp.style.height = Math.min(120, inp.scrollHeight) + 'px'; };
    inp.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('chForm').requestSubmit(); } };
    $('chForm').onsubmit = async (e) => {
      e.preventDefault(); const txt = inp.value.trim(); if (!txt) return;
      $('chGo').disabled = true;
      const { data, error } = await sb.rpc('dk_venue_msg_send', { p_venue: V.id, p_body: txt, p_customer: c });
      $('chGo').disabled = false;
      if (error) return toast(/NO_THREAD/.test(error.message) ? 'You can reply once the player messages you' : /RATE_LIMIT/.test(error.message) ? 'Slow down a little' : errMsg(error));
      inp.value = ''; inp.style.height = 'auto';
      if (data && !chatMsgs.some((x) => x.id === data.id)) { chatMsgs.push(data); paintThread(); }
      loadThreads();
    };
    const { data } = await sb.from('dk_venue_msgs').select('id,customer,from_venue,body,created_at').eq('venue_id', V.id).eq('customer', c).order('created_at', { ascending: false }).limit(300);
    if (chatWith !== c) return;
    chatMsgs = (data || []).reverse(); paintThread();
    await sb.rpc('dk_venue_msg_read', { p_venue: V.id, p_customer: c }); chatBadge(); loadThreads();
    if (!matchMedia('(pointer: coarse)').matches) inp.focus();
  }
  function paintThread() {
    const el = $('chMsgs'); if (!el) return;
    let last = 0;
    el.innerHTML = chatMsgs.length ? chatMsgs.map((m) => { const t = new Date(m.created_at).getTime(), gap = t - last > 15 * 60e3; last = t; return (gap ? '<div class="bk-chat-t">' + new Date(m.created_at).toLocaleString('en-PH', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + '</div>' : '') + '<div class="bk-msg ' + (m.from_venue ? 'me' : 'them') + '">' + esc(m.body).replace(/\n/g, '<br>') + '</div>'; }).join('') : '<div class="bk-empty sm">No messages yet.</div>';
    el.scrollTop = el.scrollHeight;
  }

  async function refreshBadge() {
    const { count } = await sb.from('dk_bookings').select('id', { count: 'exact', head: true }).eq('venue_id', V.id).in('status', ['pending', 'paid']);
    const n = count || 0, b = $('vnBadge');
    if (b) { b.textContent = n > 99 ? '99+' : n; b.classList.toggle('hidden', !n); }
    if (lastPend >= 0 && n > lastPend) chime();
    lastPend = n;
    if (navigator.setAppBadge) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
  }
  function chime() { try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; g.gain.setValueAtTime(0.15, a.currentTime); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + 0.5); o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + 0.5); } catch (e) {} }
  function listen() {
    if (rt) { try { sb.removeChannel(rt); } catch (e) {} }
    let t = 0;
    const kick = () => { clearTimeout(t); t = setTimeout(() => { refreshBadge(); if (view === 'book') loadBookings(); if (view === 'cal') loadCal(); }, 400); };
    rt = sb.channel('venue-' + V.id).on('postgres_changes', { event: '*', schema: 'public', table: 'dk_bookings', filter: 'venue_id=eq.' + V.id }, kick)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'dk_venue_msgs', filter: 'venue_id=eq.' + V.id }, (p) => onMsg(p.new)).subscribe();
    chatBadge();
    clearInterval(listen.i); listen.i = setInterval(kick, 60000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') kick(); });
  }

  /* ---------- Bookings ---------- */
  function viewBookings() {
    const s = status();
    main((s.k === 'off' || s.k === 'grace' ? '<div class="bk-paused">' + IC.card + '<div><b>' + (s.k === 'off' ? 'Online booking is closed' : 'Your subscription ended — 2-day grace period') + '</b><span>' + (role === 'owner' ? 'Renew in Billing to keep your page taking bookings.' : 'Ask the owner to renew in Billing.') + '</span></div>' + (role === 'owner' ? '<button class="bk-btn sm" data-go="bill">Renew</button>' : '') + '</div>' : '')
      + '<div class="vn-head"><div><h1>Bookings</h1><p class="bk-muted">Check the payment, then confirm. Unpaid QR requests release after 30 minutes.</p></div>'
      + '<div class="vn-seg" id="bkSeg">' + [['review', 'To review'], ['up', 'Upcoming'], ['past', 'Recent']].map((f) => '<button data-f="' + f[0] + '" class="' + (bookFilter === f[0] ? 'on' : '') + '">' + f[1] + '</button>').join('') + '</div></div>'
      + '<div id="bkList" class="vn-list"><div class="bk-loading"><span></span></div></div>');
    document.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => go(b.dataset.go); });
    $('bkSeg').querySelectorAll('button').forEach((b) => { b.onclick = () => { bookFilter = b.dataset.f; $('bkSeg').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); loadBookings(); }; });
    loadBookings();
  }
  const SEL = 'id,court_id,customer,name,phone,day,start_hour,hours,amount,method,pay_ref,proof_url,status,note,owner_note,expires_at,created_at';
  async function loadBookings() {
    const el = $('bkList'); if (!el) return;
    const today = manilaNow().day;
    let q = sb.from('dk_bookings').select(SEL).eq('venue_id', V.id).neq('method', 'block');
    if (bookFilter === 'review') q = q.in('status', ['pending', 'paid']).order('day').order('start_hour');
    else if (bookFilter === 'up') q = q.eq('status', 'approved').gte('day', today).order('day').order('start_hour');
    else q = q.lt('day', today).gte('day', addDays(today, -30)).order('day', { ascending: false }).order('start_hour', { ascending: false });
    const { data, error } = await q.limit(150);
    if (!$('bkList')) return;
    if (error) { el.innerHTML = '<div class="bk-empty sm">Couldn’t load bookings. Pull to refresh.</div>'; return; }
    if (!data.length) { el.innerHTML = '<div class="bk-empty"><b>' + ({ review: 'All caught up', up: 'No upcoming bookings yet', past: 'No bookings in the last 30 days' })[bookFilter] + '</b><p>' + (bookFilter === 'review' ? 'New requests show up here, and on your phone if alerts are on.' : 'Share your page link so players can book.') + '</p></div>'; return; }
    let lastDay = '';
    el.innerHTML = data.map((b) => { const hd = b.day !== lastDay ? '<h3 class="vn-day">' + (b.day === today ? 'Today · ' : '') + dayLabel(b.day, { weekday: 'long', month: 'long', day: 'numeric' }) + '</h3>' : ''; lastDay = b.day; return hd + rowHtml(b); }).join('');
    bindRows(el, data);
  }
  function rowHtml(b) {
    const st = ST[b.status] || [b.status, ''], mins = b.expires_at ? Math.max(0, Math.round((new Date(b.expires_at) - Date.now()) / 60000)) : null;
    const walk = b.note === 'Walk-in' && !b.customer;
    return '<article class="vn-bk" data-id="' + b.id + '"><div class="vn-bk-time"><b>' + fmtH(b.start_hour) + '</b><small>' + b.hours + ' hr' + (b.hours > 1 ? 's' : '') + '</small></div>'
      + '<div class="vn-bk-main"><div class="vn-bk-top"><b>' + esc(b.name || 'Player') + '</b><i class="st ' + st[1] + '">' + st[0] + (b.status === 'pending' && mins != null ? ' · ' + mins + ' min' : '') + '</i></div>'
      + '<span>' + esc(courtName(b.court_id)) + ' · ' + fmtRange(b.start_hour, b.hours) + ' · <b>' + peso(b.amount) + '</b></span>'
      + '<span class="vn-bk-meta">' + (walk ? 'Walk-in' : b.method === 'qr' ? 'QR payment' + (b.pay_ref ? ' · Ref <b>' + esc(b.pay_ref) + '</b>' : ' · no reference yet') : 'Pay at the court')
      + (b.phone ? ' · <a href="tel:' + esc(b.phone) + '">' + esc(b.phone) + '</a>' : '') + '</span>'
      + (b.note && !walk ? '<span class="vn-bk-note">“' + esc(b.note) + '”</span>' : '') + (b.owner_note ? '<span class="vn-bk-note">Your note: ' + esc(b.owner_note) + '</span>' : '') + '</div>'
      + (b.proof_url ? '<a class="vn-proof" href="' + esc(b.proof_url) + '" target="_blank" rel="noopener" title="Receipt"><img src="' + esc(b.proof_url) + '" alt="Receipt" loading="lazy"></a>' : '')
      + '<div class="vn-bk-act">' + (b.status === 'pending' || b.status === 'paid' ? '<button class="bk-btn sm" data-ok="' + b.id + '">Confirm</button><button class="bk-btn sm ghost" data-no="' + b.id + '">Decline</button>'
        : b.status === 'approved' || b.status === 'blocked' ? '<button class="bk-btn sm ghost" data-cx="' + b.id + '">Cancel</button>' : '') + '</div></article>';
  }
  function bindRows(el, data) {
    const find = (id) => data.find((x) => x.id === Number(id));
    el.querySelectorAll('[data-ok]').forEach((b) => { b.onclick = () => decide(find(b.dataset.ok), true); });
    el.querySelectorAll('[data-no]').forEach((b) => { b.onclick = () => decide(find(b.dataset.no), false); });
    el.querySelectorAll('[data-cx]').forEach((b) => { b.onclick = () => cancelSheet(find(b.dataset.cx)); });
  }
  function decide(b, ok) {
    if (ok && b.method === 'qr' && !b.pay_ref && !b.proof_url) {
      sheet('<div class="bk-sh-h"><h3>Confirm without a payment?</h3><button class="bk-x" data-close>' + IC.x + '</button></div><p class="bk-muted">' + esc(b.name) + ' hasn’t sent a reference number or receipt yet. Confirm only if you already received ' + peso(b.amount) + '.</p>'
        + '<button class="bk-btn wide" id="dcGo">Yes, I received it — confirm</button>');
      $('dcGo').onclick = () => doDecide(b, true, '');
      return;
    }
    if (ok) return doDecide(b, true, '');
    sheet('<div class="bk-sh-h"><h3>Decline booking</h3><button class="bk-x" data-close>' + IC.x + '</button></div>'
      + '<p class="bk-muted">' + esc(b.name) + ' · ' + esc(courtName(b.court_id)) + ' · ' + dayLabel(b.day) + ' · ' + fmtRange(b.start_hour, b.hours) + '</p>'
      + '<div class="vn-chips">' + ['Payment not received', 'Wrong amount', 'Court not available', 'Please call us'].map((t) => '<button type="button" data-r="' + esc(t) + '">' + esc(t) + '</button>').join('') + '</div>'
      + '<label class="bk-f"><span>Note to the player (optional)</span><input id="dcNote" maxlength="200"></label><button class="bk-btn wide danger" id="dcGo">Decline booking</button>');
    $('bkSheet').querySelectorAll('[data-r]').forEach((x) => { x.onclick = () => { $('dcNote').value = x.dataset.r; }; });
    $('dcGo').onclick = () => doDecide(b, false, $('dcNote').value);
  }
  async function doDecide(b, ok, note) {
    const { error } = await sb.rpc('dk_booking_decide', { p_id: b.id, p_approve: ok, p_note: note || null });
    closeSheet();
    if (error) { toast(errMsg(error)); } else toast(ok ? 'Booking confirmed' : 'Booking declined');
    refreshBadge(); if (view === 'book') loadBookings(); else loadCal();
  }
  function cancelSheet(b) {
    const blk = b.status === 'blocked';
    sheet('<div class="bk-sh-h"><h3>' + (blk ? 'Remove block' : 'Cancel booking') + '</h3><button class="bk-x" data-close>' + IC.x + '</button></div>'
      + '<p class="bk-muted">' + esc(blk ? (b.note || 'Blocked') : b.name) + ' · ' + esc(courtName(b.court_id)) + ' · ' + dayLabel(b.day) + ' · ' + fmtRange(b.start_hour, b.hours) + '</p>'
      + (blk ? '' : '<p class="bk-muted">The slot opens again for booking. Refunds, if any, are handled by you directly.</p>')
      + '<button class="bk-btn wide danger" id="cxGo">' + (blk ? 'Remove block' : 'Cancel this booking') + '</button>');
    $('cxGo').onclick = async () => {
      const { error } = await sb.rpc('dk_booking_cancel', { p_id: b.id });
      closeSheet(); toast(error ? errMsg(error) : blk ? 'Block removed' : 'Booking cancelled');
      if (view === 'book') loadBookings(); else loadCal();
    };
  }

  /* ---------- Calendar ---------- */
  function viewCalendar() {
    main('<div class="vn-head"><div><h1>Calendar</h1><p class="bk-muted">Tap an empty hour to block it or record a walk-in.</p></div>'
      + '<div class="vn-datebar"><button class="vn-ib" id="calPrev" aria-label="Previous day">' + IC.left + '</button><label class="vn-date"><b id="calLbl"></b><input type="date" id="calPick"></label><button class="vn-ib" id="calNext" aria-label="Next day">' + IC.right + '</button><button class="bk-chip" id="calToday">Today</button></div></div>'
      + '<div class="vn-calsum" id="calSum"></div><div class="vn-cal-wrap"><div class="vn-cal" id="calGrid"><div class="bk-loading"><span></span></div></div></div>');
    $('calPrev').onclick = () => { calDay = addDays(calDay, -1); loadCal(); };
    $('calNext').onclick = () => { calDay = addDays(calDay, 1); loadCal(); };
    $('calToday').onclick = () => { calDay = manilaNow().day; loadCal(); };
    $('calPick').onchange = () => { if ($('calPick').value) { calDay = $('calPick').value; loadCal(); } };
    loadCal();
  }
  async function loadCal() {
    if (!$('calGrid')) return;
    $('calLbl').textContent = (calDay === manilaNow().day ? 'Today · ' : '') + dayLabel(calDay, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
    $('calPick').value = calDay;
    const { data } = await sb.from('dk_bookings').select(SEL).eq('venue_id', V.id).eq('day', calDay).in('status', ACTIVE);
    if (!$('calGrid')) return;
    const list = data || [], cs = activeCourts(), now = manilaNow();
    const appr = list.filter((b) => b.status === 'approved'), hrs = appr.reduce((a, b) => a + b.hours, 0);
    const open = Math.max(1, cs.length * (V.close_hour - V.open_hour));
    $('calSum').innerHTML = stat('Sales', peso(appr.reduce((a, b) => a + b.amount, 0))) + stat('Confirmed', appr.length) + stat('To review', list.filter((b) => b.status === 'pending' || b.status === 'paid').length) + stat('Court use', Math.round(hrs / open * 100) + '%');
    if (!cs.length) { $('calGrid').innerHTML = '<div class="bk-empty sm">Add courts in My page first.</div>'; return; }
    const g = $('calGrid'); g.style.setProperty('--cols', cs.length);
    let h = '<div class="vn-cal-h vn-cal-corner"></div>' + cs.map((c) => '<div class="vn-cal-h">' + esc(c.name) + '</div>').join('');
    for (let hr = V.open_hour; hr < V.close_hour; hr++) {
      const peak = (hr >= V.peak_from && hr < V.peak_to) || (V.weekend_peak && isWeekend(calDay));
      h += '<div class="vn-cal-t' + (peak ? ' peak' : '') + '">' + fmtSlot(hr) + '</div>';
      cs.forEach((c) => {
        const b = list.find((x) => x.court_id === c.id && hr >= x.start_hour && hr < x.start_hour + x.hours);
        if (b && b.start_hour === hr) {
          const st = ST[b.status] || ['', ''];
          h += '<button class="vn-ev ' + b.status + '" style="grid-row: span ' + Math.min(b.hours, V.close_hour - hr) + '" data-b="' + b.id + '"><b>' + esc(b.status === 'blocked' ? (b.note || 'Blocked') : b.name) + '</b><small>' + fmtRange(b.start_hour, b.hours) + (b.status !== 'blocked' ? ' · ' + peso(b.amount) : '') + '</small><i>' + st[0] + '</i></button>';
        } else if (!b) {
          const past = calDay < now.day || (calDay === now.day && hr < now.hour);
          h += '<button class="vn-slot' + (past ? ' past' : '') + '" data-c="' + c.id + '" data-h="' + hr + '" aria-label="' + esc(c.name) + ' ' + fmtSlot(hr) + '">' + IC.plus + '</button>';
        } else if (b.start_hour < V.open_hour && hr === V.open_hour) {
          h += '<button class="vn-ev ' + b.status + '" style="grid-row: span ' + Math.min(b.start_hour + b.hours - hr, V.close_hour - hr) + '" data-b="' + b.id + '"><b>' + esc(b.name) + '</b></button>';
        }
      });
    }
    g.innerHTML = h;
    g.querySelectorAll('[data-b]').forEach((x) => { x.onclick = () => eventSheet(list.find((b) => b.id === Number(x.dataset.b))); });
    g.querySelectorAll('[data-c]').forEach((x) => { x.onclick = () => slotSheet(Number(x.dataset.c), Number(x.dataset.h), list); });
  }
  const stat = (k, v) => '<div class="vn-stat"><small>' + k + '</small><b>' + v + '</b></div>';
  function eventSheet(b) {
    const st = ST[b.status] || ['', ''];
    sheet('<div class="bk-sh-h"><h3>' + esc(b.status === 'blocked' ? 'Blocked time' : b.name) + '</h3><button class="bk-x" data-close>' + IC.x + '</button></div>'
      + '<div class="vn-list">' + rowHtml(b) + '</div>');
    bindRows($('bkSheet'), [b]);
    void st;
  }
  function slotSheet(courtId, hr, list) {
    const c = courts.find((x) => x.id === courtId);
    let maxH = 1; while (hr + maxH < V.close_hour && maxH < 12 && !list.some((x) => x.court_id === courtId && hr + maxH >= x.start_hour && hr + maxH < x.start_hour + x.hours)) maxH++;
    const priceOf = (n) => { let t = 0; for (let k = hr; k < hr + n; k++) t += ((k >= V.peak_from && k < V.peak_to) || (V.weekend_peak && isWeekend(calDay))) ? c.rate_peak : c.rate_off; return t; };
    sheet('<div class="bk-sh-h"><h3>' + esc(c.name) + ' · ' + fmtH(hr) + '</h3><button class="bk-x" data-close>' + IC.x + '</button></div>'
      + '<div class="vn-seg wide" id="slSeg"><button data-k="walk" class="on">Walk-in</button><button data-k="block">Block time</button></div>'
      + '<form class="bk-form" id="slForm"><label class="bk-f"><span>How long</span><select id="slH">' + Array.from({ length: maxH }, (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + ' hour' + (i ? 's' : '') + ' · ' + fmtRange(hr, i + 1) + '</option>').join('') + '</select></label>'
      + '<div id="slWalk"><div class="vn-row2"><label class="bk-f"><span>Player name</span><input id="slName" maxlength="60" placeholder="Walk-in"></label><label class="bk-f"><span>Mobile (optional)</span><input id="slPhone" inputmode="tel" maxlength="20"></label></div>'
      + '<label class="bk-f"><span>Amount paid</span><input id="slAmt" type="number" min="0" max="1000000" value="' + priceOf(1) + '"></label></div>'
      + '<label class="bk-f hidden" id="slNoteF"><span>Reason (shown only to you)</span><input id="slNote" maxlength="200" placeholder="Maintenance, private event, coaching…"></label>'
      + '<button class="bk-btn wide" id="slGo">Save walk-in</button></form>');
    let kind = 'walk';
    $('slH').onchange = () => { $('slAmt').value = priceOf(+$('slH').value); };
    $('slSeg').querySelectorAll('button').forEach((b) => { b.onclick = () => { kind = b.dataset.k; $('slSeg').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); $('slWalk').classList.toggle('hidden', kind !== 'walk'); $('slNoteF').classList.toggle('hidden', kind === 'walk'); $('slGo').textContent = kind === 'walk' ? 'Save walk-in' : 'Block this time'; }; });
    $('slForm').onsubmit = async (e) => {
      e.preventDefault(); $('slGo').disabled = true;
      const n = +$('slH').value;
      const { error } = kind === 'walk'
        ? await sb.rpc('dk_walkin', { p_court: courtId, p_day: calDay, p_start: hr, p_hours: n, p_name: $('slName').value.trim(), p_phone: $('slPhone').value.trim(), p_amount: Math.max(0, Math.round(+$('slAmt').value || 0)) })
        : await sb.rpc('dk_block', { p_court: courtId, p_day: calDay, p_start: hr, p_hours: n, p_note: $('slNote').value.trim() });
      closeSheet(); toast(error ? errMsg(error) : kind === 'walk' ? 'Walk-in saved' : 'Time blocked'); loadCal();
    };
  }

  /* ---------- Sales ---------- */
  function viewSales() {
    main('<div class="vn-head"><div><h1>Sales</h1><p class="bk-muted">Confirmed bookings and walk-ins. Payments go straight to you.</p></div>'
      + '<div class="vn-datebar"><button class="vn-ib" id="slPrev" aria-label="Previous month">' + IC.left + '</button><b class="vn-date" id="slLbl"></b><button class="vn-ib" id="slNext" aria-label="Next month">' + IC.right + '</button></div></div>'
      + '<div id="slBody"><div class="bk-loading"><span></span></div></div>');
    const shift = (n) => { const [y, m] = salesMonth.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); salesMonth = d.toISOString().slice(0, 7); loadSales(); };
    $('slPrev').onclick = () => shift(-1); $('slNext').onclick = () => shift(1);
    loadSales();
  }
  async function loadSales() {
    const [y, m] = salesMonth.split('-').map(Number), first = salesMonth + '-01', dim = new Date(Date.UTC(y, m, 0)).getUTCDate(), last = salesMonth + '-' + String(dim).padStart(2, '0');
    $('slLbl').textContent = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-PH', { timeZone: 'UTC', month: 'long', year: 'numeric' });
    const { data } = await sb.from('dk_bookings').select('court_id,day,hours,amount,method,note,customer').eq('venue_id', V.id).eq('status', 'approved').gte('day', first).lte('day', last).limit(5000);
    if (!$('slBody')) return;
    const list = data || [], today = manilaNow().day, total = list.reduce((a, b) => a + b.amount, 0);
    const byDay = Array.from({ length: dim }, (_, i) => list.filter((b) => b.day === salesMonth + '-' + String(i + 1).padStart(2, '0')).reduce((a, b) => a + b.amount, 0));
    const max = Math.max(1, ...byDay), walk = list.filter((b) => b.note === 'Walk-in' && !b.customer), qr = list.filter((b) => b.method === 'qr'), cash = list.filter((b) => b.method === 'court' && !(b.note === 'Walk-in' && !b.customer));
    const sum = (a) => peso(a.reduce((x, b) => x + b.amount, 0));
    const todayAmt = list.filter((b) => b.day === today).reduce((a, b) => a + b.amount, 0);
    $('slBody').innerHTML = '<div class="vn-stats">' + stat('This month', peso(total)) + (today.slice(0, 7) === salesMonth ? stat('Today', peso(todayAmt)) : '') + stat('Bookings', list.length) + stat('Hours played', list.reduce((a, b) => a + b.hours, 0)) + '</div>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Daily sales</h2><small>' + peso(total) + ' total</small></div><div class="vn-bars">'
      + byDay.map((v, i) => '<div class="vn-bar' + (salesMonth + '-' + String(i + 1).padStart(2, '0') === today ? ' now' : '') + '" title="' + (i + 1) + ': ' + peso(v) + '"><i style="height:' + Math.round(v / max * 100) + '%"></i><small>' + ((i + 1) % 5 === 0 || i === 0 ? i + 1 : '') + '</small></div>').join('') + '</div></section>'
      + '<div class="vn-split"><section class="bk-card"><div class="bk-card-h"><h2>By court</h2></div><table class="bk-rates"><thead><tr><th>Court</th><th>Bookings</th><th>Sales</th></tr></thead><tbody>'
      + courts.map((c) => { const a = list.filter((b) => b.court_id === c.id); return a.length || c.active ? '<tr><td>' + esc(c.name) + '</td><td>' + a.length + '</td><td>' + sum(a) + '</td></tr>' : ''; }).join('') + '</tbody></table></section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>By payment</h2></div><table class="bk-rates"><thead><tr><th>Method</th><th>Bookings</th><th>Sales</th></tr></thead><tbody>'
      + '<tr><td>QR payment</td><td>' + qr.length + '</td><td>' + sum(qr) + '</td></tr><tr><td>Pay at the court</td><td>' + cash.length + '</td><td>' + sum(cash) + '</td></tr><tr><td>Walk-ins</td><td>' + walk.length + '</td><td>' + sum(walk) + '</td></tr></tbody></table></section></div>';
  }

  /* ---------- My page (owner) ---------- */
  function viewPage() {
    const v = V, f = (id, label, val, attrs) => '<label class="bk-f"><span>' + label + '</span><input id="' + id + '" value="' + esc(val || '') + '" ' + (attrs || '') + '></label>';
    main('<div class="vn-head"><div><h1>My page</h1><p class="bk-muted">What players see at <a href="/book/' + esc(v.slug) + '" target="_blank" rel="noopener">dinkykong.pro/book/' + esc(v.slug) + '</a></p></div><a class="bk-btn ghost sm" href="/book/' + esc(v.slug) + '" target="_blank" rel="noopener">' + IC.ext + 'Preview</a></div>'
      + '<form id="pgForm" class="vn-split">'
      + '<div class="vn-col"><section class="bk-card"><div class="bk-card-h"><h2>Branding</h2></div>'
      + '<div class="vn-logo-row"><button type="button" class="vn-logo" id="pgLogo">' + (v.logo_url ? '<img src="' + esc(v.logo_url) + '" alt="">' : IC.img + '<span>Logo</span>') + '</button><div class="vn-grow">' + f('pgName', 'Venue name', v.name, 'maxlength="60" required') + f('pgTag', 'Tagline', v.tagline, 'maxlength="90" placeholder="Indoor courts · open daily"') + '</div></div>'
      + '<label class="bk-f"><span>Short bio <small class="vn-cnt" id="pgBioN"></small></span><textarea id="pgBio" maxlength="400" rows="3" placeholder="Tell players about your venue: the courts, events you host, parking, what makes it special…">' + esc(v.bio || '') + '</textarea></label>'
      + '<div class="bk-f"><span>Cover photos (up to 4)</span><div class="vn-photos" id="pgPhotos"></div></div>'
      + '<div class="bk-f"><span>Brand colour</span><div class="vn-colors" id="pgColors"></div></div></section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Contact & location</h2></div>'
      + '<div class="vn-row2">' + f('pgPhone', 'Contact number', v.phone, 'inputmode="tel" maxlength="20"') + f('pgAddr', 'Address', v.address, 'maxlength="160"') + '</div>'
      + '<div class="bk-f"><span>Map pin <small class="vn-cnt">players get Google Maps directions to this spot</small></span><div class="vn-pick" id="pgPick"><div class="bk-loading"><span></span></div></div>'
      + '<div class="vn-pick-bar"><span id="pgPinTxt" class="bk-muted"></span><button type="button" class="bk-btn ghost sm" id="pgLocate">' + IC.loc + 'Use my location</button><button type="button" class="bk-btn ghost sm" id="pgPinClr">Clear</button></div></div>'
      + f('pgMap', 'Google Maps link (optional)', v.map_url, 'type="url" maxlength="300" placeholder="Paste a Google Maps link — the pin moves there"')
      + '<div class="vn-row2">' + f('pgFb', 'Facebook page', v.fb_url, 'type="url" maxlength="300" placeholder="https://facebook.com/…"') + f('pgMsg', 'Messenger link', v.messenger_url, 'type="url" maxlength="300" placeholder="https://m.me/…"') + '</div>'
      + '<label class="bk-f"><span>House rules</span><textarea id="pgRules" maxlength="1500" placeholder="Non-marking shoes only. Arrive 10 minutes early…">' + esc(v.rules || '') + '</textarea></label></section></div>'
      + '<div class="vn-col"><section class="bk-card"><div class="bk-card-h"><h2>Hours & rates</h2></div>'
      + '<div class="vn-row2"><label class="bk-f"><span>Opens</span>' + hourSel('pgOpen', v.open_hour) + '</label><label class="bk-f"><span>Closes</span>' + hourSel('pgClose', v.close_hour, true) + '</label></div>'
      + '<div class="vn-row2"><label class="bk-f"><span>Peak from</span>' + hourSel('pgPF', v.peak_from) + '</label><label class="bk-f"><span>Peak until</span>' + hourSel('pgPT', v.peak_to, true) + '</label></div>'
      + '<label class="vn-check"><input type="checkbox" id="pgWE"' + (v.weekend_peak ? ' checked' : '') + '><span>Charge peak rates all day on weekends</span></label>'
      + '<label class="bk-f"><span>Players can cancel up to</span><select id="pgCancel">' + [0, 2, 6, 12, 24, 48, 72].map((h) => '<option value="' + h + '"' + (h === v.cancel_hours ? ' selected' : '') + '>' + (h ? h + ' hours before' : 'any time before') + '</option>').join('') + '</select></label>'
      + '<div class="bk-f"><span>Courts & hourly rates</span><div id="pgCourts" class="vn-courts"></div><button type="button" class="bk-btn ghost sm" id="pgAddCourt">' + IC.plus + 'Add court</button></div></section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>How players pay you</h2></div>'
      + '<div class="vn-qr-row"><button type="button" class="vn-qrup" id="pgQr">' + (v.pay_qr_url ? '<img src="' + esc(v.pay_qr_url) + '" alt="">' : IC.img + '<span>Upload your GCash / Maya / bank QR</span>') + '</button><div class="vn-grow">'
      + f('pgPayName', 'Account name', v.pay_name, 'maxlength="60"') + f('pgPayNum', 'Account number', v.pay_number, 'maxlength="40"') + '</div></div>'
      + '<label class="vn-check"><input type="checkbox" id="pgCourtPay"' + (v.allow_court_pay ? ' checked' : '') + '><span>Also allow “pay at the court”</span></label></section>'
      + '<div class="vn-save"><button class="bk-btn wide" id="pgSave">Save changes</button></div></div></form>'
      + verifyCard(v)
      + '<section class="bk-card vn-danger"><div class="bk-card-h"><h2>Booking page status</h2></div>'
      + '<div class="vn-dz"><div><b>' + (v.published === false ? 'Your page is offline' : 'Your page is online') + '</b><span>' + (v.published === false ? 'Players can’t open your page or book. Your bookings, sales and settings are kept — turn it back on any time.' : 'Take it offline to stop new bookings and hide it from players. Nothing is deleted.') + '</span></div>'
      + '<button type="button" class="bk-btn sm ' + (v.published === false ? '' : 'ghost') + '" id="pgPub">' + (v.published === false ? 'Put back online' : 'Take offline') + '</button></div>'
      + '<div class="vn-dz bad"><div><b>Delete booking system forever</b><span>Removes your page, courts, all bookings, sales history and staff. Paid months are not refunded. This can’t be undone.</span></div>'
      + '<button type="button" class="bk-btn sm danger" id="pgDel">Delete forever</button></div></section>');
    $('pgPub').onclick = () => {
      const off = v.published !== false;
      sheet('<div class="bk-sh-h"><h3>' + (off ? 'Take your page offline?' : 'Put your page back online?') + '</h3><button class="bk-x" data-close>' + IC.x + '</button></div>'
        + '<p class="bk-muted">' + (off ? 'Players won’t be able to open dinkykong.pro/book/' + esc(v.slug) + ' or make new bookings. Bookings already confirmed stay on your calendar.' : 'Players can find and book your courts again' + (status().k === 'off' ? ' once your subscription is active.' : '.')) + '</p>'
        + '<button class="bk-btn wide' + (off ? ' danger' : '') + '" id="pubGo">' + (off ? 'Take offline' : 'Put back online') + '</button>');
      $('pubGo').onclick = async () => {
        $('pubGo').disabled = true;
        const { data, error } = await sb.from('dk_venues').update({ published: !off }).eq('id', V.id).select().single();
        closeSheet(); if (error) return toast(errMsg(error));
        V = data; paintHead(); toast(off ? 'Your page is offline' : 'Your page is back online'); viewPage();
      };
    };
    $('pgDel').onclick = () => {
      sheet('<div class="bk-sh-h"><h3>Delete forever?</h3><button class="bk-x" data-close>' + IC.x + '</button></div>'
        + '<p class="bk-muted">This permanently deletes <b>' + esc(v.name) + '</b>: your booking page, ' + activeCourts().length + ' court(s), every booking, your sales history and staff access. Paid months are not refunded.</p>'
        + '<p class="bk-muted">If you only want to pause, use <b>Take offline</b> instead.</p>'
        + '<label class="bk-f"><span>Type <b>' + esc(v.slug) + '</b> to confirm</span><input id="delSlug" autocomplete="off" autocapitalize="off" spellcheck="false"></label>'
        + '<button class="bk-btn wide danger" id="delGo" disabled>Delete my booking system</button>');
      $('delSlug').oninput = () => { $('delGo').disabled = $('delSlug').value.trim().toLowerCase() !== v.slug; };
      $('delGo').onclick = async () => {
        $('delGo').disabled = true;
        const { error } = await sb.rpc('dk_venue_delete', { p_venue: V.id, p_confirm: $('delSlug').value });
        if (error) { $('delGo').disabled = false; return toast(errMsg(error)); }
        closeSheet(); if (rt) { try { sb.removeChannel(rt); } catch (e) {} rt = null; }
        clearInterval(listen.i); V = null; courts = []; lastPend = -1;
        $('vnStatus').classList.add('hidden'); $('vnView').classList.add('hidden'); $('vnTitle').textContent = 'Court Booking'; $('vnLogo').src = '/icons/dk-badge.webp';
        document.documentElement.style.removeProperty('--brand');
        if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
        history.replaceState(null, '', '/venue.html');
        toast('Your booking system was deleted'); start();
      };
    };
    if ($('vfAsk')) $('vfAsk').onclick = async () => {
      $('vfAsk').disabled = true;
      const { error } = await sb.rpc('dk_venue_verify_request', { p_venue: V.id });
      if (error) { $('vfAsk').disabled = false; return toast(/NEED_DETAILS/.test(error.message) ? 'Add your address, contact number and at least one photo first, then save' : /ALREADY/.test(error.message) ? 'Your court is already verified' : errMsg(error)); }
      const r = await sb.from('dk_venues').select('*').eq('id', V.id).single(); if (r.data) V = r.data;
      toast('Request sent — DinkyKong will review your court'); viewPage();
    };
    const bioN = () => { $('pgBioN').textContent = $('pgBio').value.length + ' / 400'; }; $('pgBio').oninput = bioN; bioN();
    const draft = { lat: v.lat, lng: v.lng, logo: v.logo_url, photos: (v.photos || []).slice(), color: v.color || '#39ff14', qr: v.pay_qr_url, courts: activeCourts().map((c) => Object.assign({}, c)) };
    const paintPhotos = () => {
      $('pgPhotos').innerHTML = draft.photos.map((p, i) => '<div class="vn-ph"><img src="' + esc(p) + '" alt=""><button type="button" data-rm="' + i + '" aria-label="Remove photo">' + IC.x + '</button></div>').join('')
        + (draft.photos.length < 4 ? '<button type="button" class="vn-ph add" id="pgAddPh">' + IC.plus + '<span>Add photo</span></button>' : '');
      $('pgPhotos').querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => { draft.photos.splice(+b.dataset.rm, 1); paintPhotos(); }; });
      if ($('pgAddPh')) $('pgAddPh').onclick = () => up('venue', { max: 1600 }, (u) => { draft.photos.push(u); paintPhotos(); });
    };
    const COLORS = ['#39ff14', '#22d3ee', '#3b82f6', '#a855f7', '#ec4899', '#f97316', '#facc15', '#10b981', '#ef4444', '#ffffff'];
    const paintColors = () => {
      $('pgColors').innerHTML = COLORS.map((c) => '<button type="button" style="--c:' + c + '" class="' + (draft.color.toLowerCase() === c ? 'on' : '') + '" data-c="' + c + '" aria-label="' + c + '"></button>').join('') + '<label class="vn-cpick" title="Custom colour"><input type="color" id="pgColor" value="' + esc(draft.color) + '"></label>';
      $('pgColors').querySelectorAll('[data-c]').forEach((b) => { b.onclick = () => { draft.color = b.dataset.c; paintColors(); }; });
      $('pgColor').oninput = (e) => { draft.color = e.target.value; document.documentElement.style.setProperty('--brand', draft.color); };
      document.documentElement.style.setProperty('--brand', draft.color);
    };
    const paintCourts = () => {
      const list = draft.courts.filter((c) => !c._del);
      $('pgCourts').innerHTML = '<div class="vn-court h"><span>Name</span><span>Off-peak</span><span>Peak</span><span></span></div>' + draft.courts.map((c, i) => c._del ? '' : '<div class="vn-court' + (c.active ? '' : ' off') + '"><input data-i="' + i + '" data-k="name" value="' + esc(c.name) + '" maxlength="30" aria-label="Court name"><input data-i="' + i + '" data-k="rate_off" type="number" min="0" value="' + c.rate_off + '" aria-label="Off-peak rate"><input data-i="' + i + '" data-k="rate_peak" type="number" min="0" value="' + c.rate_peak + '" aria-label="Peak rate"><button type="button" data-del="' + i + '" aria-label="Remove court">' + IC.x + '</button></div>').join('')
        + '<p class="bk-muted">' + list.length + ' court' + (list.length === 1 ? '' : 's') + ' · ₱188 each per month after your trial.</p>';
      $('pgCourts').querySelectorAll('input').forEach((x) => { x.oninput = () => { const c = draft.courts[+x.dataset.i]; c[x.dataset.k] = x.type === 'number' ? Math.max(0, Math.round(+x.value || 0)) : x.value; }; });
      $('pgCourts').querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => { const c = draft.courts[+b.dataset.del]; if (c.id) c._del = true; else draft.courts.splice(+b.dataset.del, 1); paintCourts(); }; });
    };
    $('pgAddCourt').onclick = () => { if (draft.courts.filter((c) => !c._del).length >= 30) return toast('Up to 30 courts'); const prev = draft.courts.filter((c) => !c._del).slice(-1)[0]; draft.courts.push({ name: 'Court ' + (draft.courts.filter((c) => !c._del).length + 1), rate_off: prev ? prev.rate_off : 300, rate_peak: prev ? prev.rate_peak : 400, active: true }); paintCourts(); };
    $('pgLogo').onclick = () => up('logo', { max: 512, square: true }, (u) => { draft.logo = u; $('pgLogo').innerHTML = '<img src="' + esc(u) + '" alt="">'; });
    $('pgQr').onclick = () => up('payqr', { max: 1000 }, (u) => { draft.qr = u; $('pgQr').innerHTML = '<img src="' + esc(u) + '" alt="">'; });
    paintPhotos(); paintColors(); paintCourts(); mountPicker(draft);
    $('pgForm').onsubmit = async (e) => {
      e.preventDefault();
      const open = +$('pgOpen').value, close = +$('pgClose').value, pf = +$('pgPF').value, pt = +$('pgPT').value;
      if (close <= open) return toast('Closing time must be after opening time');
      if (pt <= pf) return toast('Peak “until” must be after peak “from”');
      const url = (id) => { const x = $(id).value.trim(); return x && !/^https?:\/\//i.test(x) ? 'https://' + x : x || null; };
      const row = { name: $('pgName').value.trim(), tagline: $('pgTag').value.trim() || null, bio: $('pgBio').value.trim() || null, lat: draft.lat == null ? null : +(+draft.lat).toFixed(6), lng: draft.lng == null ? null : +(+draft.lng).toFixed(6), logo_url: draft.logo || null, photos: draft.photos, color: draft.color,
        phone: $('pgPhone').value.trim() || null, address: $('pgAddr').value.trim() || null, map_url: url('pgMap'), fb_url: url('pgFb'), messenger_url: url('pgMsg'), rules: $('pgRules').value.trim() || null,
        open_hour: open, close_hour: close, peak_from: pf, peak_to: pt, weekend_peak: $('pgWE').checked, cancel_hours: +$('pgCancel').value,
        pay_qr_url: draft.qr || null, pay_name: $('pgPayName').value.trim() || null, pay_number: $('pgPayNum').value.trim() || null, allow_court_pay: $('pgCourtPay').checked };
      if (!row.name) return toast('Enter the venue name');
      if (!row.pay_qr_url && !row.allow_court_pay) return toast('Upload your payment QR or allow paying at the court');
      $('pgSave').disabled = true;
      const { data, error } = await sb.from('dk_venues').update(row).eq('id', V.id).select().single();
      if (error) { $('pgSave').disabled = false; return toast(errMsg(error)); }
      V = data;
      let cerr = null, n = 0;
      for (const c of draft.courts) {
        n++;
        if (c._del) {
          // a court with booking history is only hidden, so past sales stay intact
          const { count } = await sb.from('dk_bookings').select('id', { count: 'exact', head: true }).eq('court_id', c.id);
          const d = count ? await sb.from('dk_venue_courts').update({ active: false }).eq('id', c.id) : await sb.from('dk_venue_courts').delete().eq('id', c.id);
          cerr = cerr || d.error;
        } else if (c.id) {
          const o = courts.find((x) => x.id === c.id);
          if (!o || o.name !== c.name || o.rate_off !== c.rate_off || o.rate_peak !== c.rate_peak || !o.active || o.sort !== n) { const u = await sb.from('dk_venue_courts').update({ name: String(c.name).trim().slice(0, 30) || 'Court ' + n, rate_off: c.rate_off, rate_peak: c.rate_peak, active: true, sort: n }).eq('id', c.id); cerr = cerr || u.error; }
        } else { const u = await sb.from('dk_venue_courts').insert({ venue_id: V.id, name: String(c.name).trim().slice(0, 30) || 'Court ' + n, rate_off: c.rate_off, rate_peak: c.rate_peak, active: true, sort: n }); cerr = cerr || u.error; }
      }
      await loadCourts(); paintHead();
      toast(cerr ? errMsg(cerr) : 'Saved — your page is updated'); viewPage();
    };
  }
  function verifyCard(v) {
    const ready = v.address && v.phone && (v.photos || []).length;
    return '<section class="bk-card vn-verify' + (v.verified ? ' ok' : '') + '"><div class="vn-vf-ic">' + VB + '</div><div class="vn-vf-t">'
      + (v.verified ? '<b>Verified court</b><span>DinkyKong checked your venue' + (v.verified_at ? ' on ' + dateLabel(v.verified_at) : '') + '. Players see the Verified badge on your page and on the DinkyKong Home screen.</span>'
        : v.verify_requested_at ? '<b>Verification requested</b><span>Sent ' + dateLabel(v.verify_requested_at) + '. DinkyKong may call your contact number to confirm. You’ll see the badge here once approved.</span>'
        : '<b>Get the Verified court badge</b><span>Show players your venue is real and checked by DinkyKong. Add your address, contact number, photos and map pin, save, then send a request.' + (ready ? '' : ' <em>Missing: ' + [!v.address && 'address', !v.phone && 'contact number', !(v.photos || []).length && 'a photo'].filter(Boolean).join(', ') + '.</em>') + '</span>')
      + '</div>' + (!v.verified && !v.verify_requested_at ? '<button type="button" class="bk-btn sm" id="vfAsk"' + (ready ? '' : ' disabled') + '>Request verification</button>' : '') + '</section>';
  }
  // Map pin picker: OpenStreetMap via Leaflet. Tap the map or drag the pin; paste a Google Maps link; or use this phone's GPS.
  const LEAFLET = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';
  function parseCoords(t) {
    t = String(t || '');
    const m = t.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || t.match(/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || t.match(/[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i) || t.match(/^\s*(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})\s*$/);
    if (!m) return null;
    const la = +m[1], ln = +m[2];
    return la >= -90 && la <= 90 && ln >= -180 && ln <= 180 ? [la, ln] : null;
  }
  async function mountPicker(draft) {
    const box = $('pgPick'), txt = () => { const t = $('pgPinTxt'); if (t) t.textContent = draft.lat != null ? 'Pin: ' + (+draft.lat).toFixed(5) + ', ' + (+draft.lng).toFixed(5) : 'No pin yet — tap the map where your courts are.'; };
    txt();
    let map = null, mk = null;
    const set = (la, ln, fly) => {
      draft.lat = la; draft.lng = ln; txt();
      if (!map) return;
      if (la == null) { if (mk) { map.removeLayer(mk); mk = null; } return; }
      if (!mk) { mk = L.marker([la, ln], { draggable: true }).addTo(map); mk.on('dragend', () => { const p = mk.getLatLng(); set(p.lat, p.lng); }); } else mk.setLatLng([la, ln]);
      if (fly) map.setView([la, ln], Math.max(map.getZoom(), 17));
    };
    $('pgPinClr').onclick = () => set(null, null);
    $('pgLocate').onclick = () => {
      if (!navigator.geolocation) return toast('This browser can’t share its location');
      toast('Finding your location…');
      navigator.geolocation.getCurrentPosition((p) => { set(p.coords.latitude, p.coords.longitude, true); toast('Pin set — remember to save'); }, () => toast('Location blocked — tap the map instead'), { enableHighAccuracy: true, timeout: 15000 });
    };
    $('pgMap').addEventListener('input', () => { const c = parseCoords($('pgMap').value); if (c) { set(c[0], c[1], true); toast('Pin moved to the link’s location'); } else if (/goo\.gl|maps\.app/.test($('pgMap').value)) toast('Short links can’t be read — tap the map to place the pin'); });
    try {
      if (!document.getElementById('leafletCss')) { const l = document.createElement('link'); l.id = 'leafletCss'; l.rel = 'stylesheet'; l.href = LEAFLET + 'leaflet.css'; l.onerror = () => { l.onerror = null; l.href = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css'; }; document.head.appendChild(l); }
      await PBCommon.loadScript([LEAFLET + 'leaflet.js', 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js']);
    } catch (e) { box.innerHTML = '<div class="bk-empty sm">Map unavailable offline — paste a Google Maps link instead.</div>'; return; }
    if (!$('pgPick')) return;
    box.innerHTML = '';
    const has = draft.lat != null;
    map = L.map(box, { scrollWheelZoom: false, tap: true }).setView(has ? [draft.lat, draft.lng] : [11.8, 122.6], has ? 17 : 5);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    map.on('click', (e) => set(e.latlng.lat, e.latlng.lng));
    if (has) set(draft.lat, draft.lng);
    setTimeout(() => map.invalidateSize(), 200);
  }
  async function up(kind, opts, done) {
    try { toast('Uploading…'); const u = await PBMedia.pickAndUpload(sb, me.id, kind, opts); if (u) { done(u); toast('Uploaded — remember to save'); } }
    catch (e) { toast(e.message === 'Pick a photo' ? 'Pick a photo' : 'Upload failed — try another photo'); }
  }

  /* ---------- Billing (owner) ---------- */
  const PP_API = 'https://pixel8-photobooth.vercel.app/api/';
  const PKG = { 1: ['1 month', 'Monthly'], 3: ['3 months', 'Quarterly'], 6: ['6 months', 'Half-year'], 12: ['1 year', 'Yearly'] };
  let billMonths = 1, billMethod = 'qr', ppCfg = null;
  async function viewBilling() {
    main('<div class="vn-head"><div><h1>Billing</h1><p class="bk-muted">₱188 per court per month · unlimited bookings · save up to 10% on longer packages.</p></div></div><div id="blBody"><div class="bk-loading"><span></span></div></div>');
    const [{ data: q, error }, { data: hist }] = await Promise.all([sb.rpc('dk_venue_quote', { p_venue: V.id, p_months: billMonths }), sb.from('dk_venue_payments').select('*').eq('venue_id', V.id).in('status', ['pending', 'approved', 'rejected']).order('created_at', { ascending: false }).limit(24)]);
    if (!$('blBody')) return;
    if (error || !q) { $('blBody').innerHTML = '<div class="bk-empty sm">Couldn’t load billing. Try again.</div>'; return; }
    const s = status(), pend = (hist || []).find((p) => p.status === 'pending');
    const plans = q.plans || [], topup = q.kind === 'topup';
    const cur = plans.find((p) => p.months === billMonths) || plans[0] || {};
    const pkgName = (m) => m ? PKG[m][0] : 'Court top-up';
    $('blBody').innerHTML = '<div class="vn-split"><div class="vn-col"><section class="bk-card vn-plan"><div class="bk-card-h"><h2>Your plan</h2><i class="vn-pill ' + s.k + '">' + esc(s.t) + '</i></div>'
      + '<div class="vn-stats">' + stat('Courts on page', activeCourts().length) + stat('Courts paid', V.courts_paid || 0) + stat('Paid until', V.paid_until ? dateLabel(V.paid_until) : '—') + '</div>'
      + '<ul class="bk-info"><li>' + IC.cal + '<span>Packages run to the <b>end of a month</b>. After that you have a <b>2-day grace period</b>, then your page stays up but booking closes until you renew.</span></li>'
      + '<li>' + IC.card + '<span>If you haven’t paid for this month yet, it’s charged only for the days left. Paying ahead adds months after your current paid date.</span></li>'
      + '<li>' + IC.plus + '<span>Adding courts later? Pay a small top-up for the extra courts until your paid date.</span></li></ul></section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>History</h2></div>' + ((hist || []).length ? '<table class="bk-rates"><thead><tr><th>Date</th><th>Package</th><th>Amount</th><th>Status</th></tr></thead><tbody>'
        + hist.map((p) => '<tr><td>' + dateLabel(p.created_at) + '<br><small class="bk-muted">' + (p.method === 'paypal' ? 'PayPal' : 'QR ref ' + esc(p.reference)) + '</small></td><td>' + pkgName(p.months) + '<br><small class="bk-muted">' + p.courts + ' court' + (p.courts === 1 ? '' : 's') + '</small></td><td>' + peso(p.amount) + '</td><td><i class="st ' + ({ pending: 'w', approved: 'ok', rejected: 'no' }[p.status] || '') + '">' + ({ pending: 'Checking', approved: 'Paid', rejected: 'Rejected' }[p.status] || esc(p.status)) + '</i></td></tr>').join('') + '</tbody></table>' : '<p class="bk-muted">No payments yet.</p>') + '</section></div>'
      + '<div class="vn-col"><section class="bk-card vn-pay"><div class="bk-card-h"><h2>' + (pend ? 'Payment being checked' : topup ? 'Pay for your added courts' : 'Choose a package') + '</h2></div>'
      + (pend ? '<p class="bk-muted">We received your InstaPay reference <b>' + esc(pend.reference) + '</b> for ' + peso(pend.amount) + ' (' + pkgName(pend.months) + '). DinkyKong usually confirms within a few hours (8 AM – 10 PM).</p>'
        : !(cur.amount > 0) ? '<p class="bk-muted">Nothing to pay right now — you’re covered until ' + (V.paid_until ? dateLabel(V.paid_until) : 'the end of your trial') + '.</p>'
        : (topup ? '' : '<div class="vn-pkgs" id="blPkgs">' + plans.map((p) => '<button type="button" class="vn-pkg' + (p.months === billMonths ? ' on' : '') + '" data-m="' + p.months + '">'
            + (p.discount ? '<em>Save ' + p.discount + '%</em>' : '') + '<small>' + PKG[p.months][1] + '</small><b>' + peso(p.amount) + '</b>'
            + (p.discount ? '<s>' + peso(p.full) + '</s>' : '<span>' + q.courts + ' court' + (q.courts === 1 ? '' : 's') + '</span>') + '<span>until ' + dateLabel(p.period_end) + '</span></button>').join('') + '</div>')
          + '<div class="vn-quote"><span>' + (topup ? (q.courts - (V.courts_paid || 0)) + ' added court' + (q.courts - (V.courts_paid || 0) === 1 ? '' : 's') + ' until ' + dateLabel(cur.period_end) : esc(PKG[cur.months][0]) + ' · ' + q.courts + ' court' + (q.courts === 1 ? '' : 's') + (q.kind === 'month' && q.days_left < q.days_in_month ? '<br><small>this month prorated: ' + q.days_left + ' of ' + q.days_in_month + ' days</small>' : '')) + '</span>'
          + '<div><b>' + peso(cur.amount) + '</b><small>' + (cur.discount ? cur.discount + '% off · ' : '') + 'until ' + dateLabel(cur.period_end) + '</small></div></div>'
          + '<div class="vn-seg wide" id="blMeth"><button type="button" data-k="qr" class="' + (billMethod === 'qr' ? 'on' : '') + '">InstaPay QR</button><button type="button" data-k="paypal" class="' + (billMethod === 'paypal' ? 'on' : '') + '">PayPal</button></div>'
          + '<div id="blQr" class="' + (billMethod === 'qr' ? '' : 'hidden') + '"><div class="bk-qr"><img src="/icons/instapay-qr.png" alt="DinkyKong InstaPay QR"><div class="bk-qr-t"><small>Scan with GCash, Maya or any bank app</small><b>' + peso(cur.amount) + '</b><span>Pay exactly this amount</span></div>'
          + '<label class="bk-f"><span>Last 6 digits of the reference number</span><input id="blRef" inputmode="numeric" maxlength="6" pattern="[0-9]{6}" placeholder="123456"></label></div>'
          + '<button class="bk-btn wide" id="blGo">Send payment for checking</button><p class="bk-fine">Checked by DinkyKong within a few hours. Your page stays open while we check.</p></div>'
          + '<div id="blPp" class="' + (billMethod === 'paypal' ? '' : 'hidden') + '"><p class="bk-muted">Pay ' + peso(cur.amount) + ' with your PayPal account or a debit / credit card. Your plan is extended right after PayPal confirms — no waiting.</p><div id="blPpBtn" class="vn-ppbtn"><div class="bk-loading"><span></span></div></div></div>')
      + '</section></div></div>';
    document.querySelectorAll('#blPkgs [data-m]').forEach((b) => { b.onclick = () => { billMonths = Number(b.dataset.m); viewBilling(); }; });
    document.querySelectorAll('#blMeth [data-k]').forEach((b) => { b.onclick = () => { billMethod = b.dataset.k; document.querySelectorAll('#blMeth [data-k]').forEach((x) => x.classList.toggle('on', x === b)); $('blQr').classList.toggle('hidden', billMethod !== 'qr'); $('blPp').classList.toggle('hidden', billMethod !== 'paypal'); if (billMethod === 'paypal') mountPayPal(cur, topup); }; });
    if ($('blGo')) $('blGo').onclick = async () => {
      const ref = $('blRef').value.replace(/\D/g, '');
      if (ref.length !== 6) return toast('Enter the last 6 digits of the reference number');
      $('blGo').disabled = true;
      const { error: e2 } = await sb.rpc('dk_venue_pay', { p_venue: V.id, p_ref: ref, p_months: topup ? 1 : billMonths });
      if (e2) { $('blGo').disabled = false; return toast(errMsg(e2)); }
      toast('Payment sent — we’ll confirm shortly'); viewBilling();
    };
    if (billMethod === 'paypal' && $('blPpBtn')) mountPayPal(cur, topup);
  }
  async function mountPayPal(cur, topup) {
    const box = $('blPpBtn'); if (!box || box.dataset.on) return;
    box.dataset.on = '1';
    const fail = (t) => { if ($('blPpBtn')) $('blPpBtn').innerHTML = '<p class="bk-muted">' + t + '</p>'; };
    try {
      if (!ppCfg) ppCfg = await (await fetch(PP_API + 'paypal-config')).json();
      if (!ppCfg.enabled) return fail('PayPal isn’t available right now. Please use the InstaPay QR.');
      if (!window.paypal) await PBCommon.loadScript(['https://www.paypal.com/sdk/js?client-id=' + encodeURIComponent(ppCfg.clientId) + '&currency=PHP&intent=capture&components=buttons']);
    } catch (e) { return fail('Couldn’t load PayPal. Check the internet connection or use the InstaPay QR.'); }
    if (!$('blPpBtn')) return;
    box.innerHTML = '';
    let pay = null;
    const post = async (path, body) => { const r = await fetch(PP_API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'PayPal error'); return j; };
    window.paypal.Buttons({
      style: { layout: 'vertical', color: 'gold', shape: 'rect', label: 'pay', height: 45 },
      createOrder: async () => {
        const { data, error } = await sb.rpc('dk_venue_checkout', { p_venue: V.id, p_months: topup ? 1 : billMonths });
        if (error) { toast(errMsg(error)); throw error; }
        pay = data;
        const label = 'Court Booking · ' + (topup ? 'added courts' : PKG[data.months][0]) + ' · ' + V.name;
        return (await post('dk-create', { payment: data.id, amount: data.amount, label })).id;
      },
      onApprove: async (d) => {
        toast('Confirming your payment…');
        try {
          const c = await post('dk-capture', { orderID: d.orderID });
          const { data, error } = await sb.functions.invoke('venue-paypal', { body: { payment: pay.id, capture: c.captureId } });
          if (error || !data || !data.ok) throw new Error((data && data.error) || 'Could not apply the payment');
          const r = await sb.from('dk_venues').select('*').eq('id', V.id).single(); if (r.data) { V = r.data; paintHead(); }
          sheet('<div class="bk-done"><div class="bk-done-ic">✓</div><h3>Payment received</h3><p>Thank you! Your booking page is paid until <b>' + dateLabel(V.paid_until) + '</b>.</p><button class="bk-btn wide" data-close>Done</button></div>');
          billMonths = 1; viewBilling();
        } catch (e) {
          sheet('<div class="bk-sh-h"><h3>We couldn’t confirm it yet</h3><button class="bk-x" data-close>' + IC.x + '</button></div><p class="bk-muted">' + esc(e.message) + '</p><p class="bk-muted">If PayPal took the money, message DinkyKong support with your PayPal receipt and we’ll apply it by hand.</p><button class="bk-btn wide" data-close>OK</button>');
          viewBilling();
        }
      },
      onCancel: () => toast('PayPal payment cancelled'),
      onError: () => toast('PayPal had a problem — try again or use the InstaPay QR')
    }).render(box).catch(() => fail('Couldn’t show PayPal. Use the InstaPay QR instead.'));
  }

  /* ---------- Share, team & alerts ---------- */
  async function viewTeam() {
    const link = ORIGIN + '/book/' + V.slug;
    main('<div class="vn-head"><div><h1>Share & team</h1><p class="bk-muted">Post your link on Facebook, print the QR at the front desk.</p></div></div><div class="vn-split"><div class="vn-col">'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Your booking link</h2></div><div class="vn-link"><code>' + esc(link.replace('https://', '')) + '</code><button class="bk-btn sm" id="shCopy">' + IC.copy + 'Copy</button></div>'
      + '<div class="vn-shqr"><div id="shQr" class="vn-qrbox"></div><div><p class="bk-muted">Players scan this to open your booking page.</p><button class="bk-btn ghost sm" id="shDl">Download QR</button>' + (navigator.share ? ' <button class="bk-btn ghost sm" id="shShare">' + IC.share + 'Share</button>' : '') + '</div></div></section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Followers</h2><small id="flN"></small></div><p class="bk-muted">DinkyKong players who follow your courts.</p><div id="flList" class="vn-fl"><div class="bk-loading"><span></span></div></div></section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Phone alerts</h2></div><p class="bk-muted">Get a notification on this phone for every new booking, payment and chat message.</p><div id="alBox"></div></section></div>'
      + '<div class="vn-col">' + (role === 'owner' ? '<section class="bk-card"><div class="bk-card-h"><h2>Staff</h2><small>Up to 2</small></div><p class="bk-muted">Staff can confirm bookings, block times and record walk-ins. They can’t edit your page or billing.</p><div id="stList"></div>'
        + '<form class="vn-addstaff" id="stForm"><div class="vn-at"><em>@</em><input id="stHandle" maxlength="30" placeholder="their DinkyKong username" autocomplete="off"></div><button class="bk-btn sm">Add</button></form></section>'
        : '<section class="bk-card"><div class="bk-card-h"><h2>You’re staff here</h2></div><p class="bk-muted">You can confirm bookings and manage the calendar for ' + esc(V.name) + '.</p></section>') + '</div></div>');
    $('shCopy').onclick = () => { (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(() => toast('Link copied'), () => toast(link)); };
    if ($('shShare')) $('shShare').onclick = () => navigator.share({ title: V.name, text: 'Book a court at ' + V.name, url: link }).catch(() => {});
    PBCommon.loadScript(PBCommon.LIBS.qr).then(() => {
      const q = qrcode(0, 'M'); q.addData(link); q.make();
      $('shQr').innerHTML = q.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
      $('shDl').onclick = () => { const a = document.createElement('a'); a.href = q.createDataURL(10, 4); a.download = V.slug + '-booking-qr.gif'; a.click(); };
    }).catch(() => { $('shQr').textContent = 'QR unavailable offline'; });
    paintAlerts(); loadFollowers();
    if (role === 'owner') { loadStaff(); $('stForm').onsubmit = addStaff; }
  }
  async function loadFollowers() {
    const { data, count } = await sb.from('dk_venue_follows').select('created_at,member:dk_members(id,name,handle,avatar_url)', { count: 'exact' }).eq('venue_id', V.id).order('created_at', { ascending: false }).limit(60);
    const el = $('flList'); if (!el) return;
    $('flN').textContent = (count || 0).toLocaleString('en-PH');
    el.innerHTML = (data || []).length ? data.filter((f) => f.member).map((f) => '<div class="vn-staff"><span class="vn-av">' + avatar(f.member) + '</span><div><b>' + esc(f.member.name) + '</b><small>@' + esc(f.member.handle) + ' · since ' + dateLabel(f.created_at) + '</small></div></div>').join('')
      + (count > 60 ? '<p class="bk-muted">and ' + (count - 60) + ' more</p>' : '') : '<p class="bk-muted">No followers yet. Players tap <b>Follow</b> on your booking page.</p>';
  }
  async function loadStaff() {
    const { data } = await sb.from('dk_venue_staff').select('member_id,member:dk_members(id,name,handle,avatar_url)').eq('venue_id', V.id);
    const el = $('stList'); if (!el) return;
    el.innerHTML = (data || []).length ? data.map((s) => '<div class="vn-staff">' + (s.member && s.member.avatar_url ? '<img src="' + esc(s.member.avatar_url) + '" alt="">' : '<i>' + esc(((s.member && s.member.name) || '?')[0]) + '</i>') + '<div><b>' + esc(s.member ? s.member.name : 'Member') + '</b><small>@' + esc(s.member ? s.member.handle : '') + '</small></div><button class="bk-btn sm ghost" data-rm="' + s.member_id + '">Remove</button></div>').join('') : '<p class="bk-muted">No staff yet.</p>';
    el.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = async () => { const { error } = await sb.from('dk_venue_staff').delete().eq('venue_id', V.id).eq('member_id', b.dataset.rm); toast(error ? errMsg(error) : 'Staff removed'); loadStaff(); }; });
  }
  async function addStaff(e) {
    e.preventDefault();
    const h = $('stHandle').value.trim().replace(/^@/, '').toLowerCase(); if (!h) return;
    const { data: m } = await sb.from('dk_members').select('id,name').eq('handle', h).maybeSingle();
    if (!m) return toast('No DinkyKong member @' + h);
    const { error } = await sb.from('dk_venue_staff').insert({ venue_id: V.id, member_id: m.id });
    if (error) return toast(errMsg(error));
    $('stHandle').value = ''; toast(m.name + ' added as staff'); loadStaff();
  }
  const pushOK = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const b64ToU8 = (b) => { const p = '='.repeat((4 - b.length % 4) % 4), s = atob((b + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };
  async function paintAlerts() {
    const box = $('alBox'); if (!box) return;
    if (!pushOK()) { box.innerHTML = '<p class="bk-muted">This browser can’t show alerts. On iPhone, add DinkyKong to the Home Screen first, then open it from there.</p>'; return; }
    const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
    const on = Notification.permission === 'granted' && sub;
    box.innerHTML = Notification.permission === 'denied' ? '<p class="bk-muted">Alerts are blocked for this site. Allow notifications in your browser settings, then come back.</p>'
      : '<div class="vn-alert ' + (on ? 'on' : '') + '">' + IC.bell + '<span>' + (on ? 'Alerts are on for this device' : 'Alerts are off on this device') + '</span><button class="bk-btn sm' + (on ? ' ghost' : '') + '" id="alGo">' + (on ? 'Send test' : 'Turn on') + '</button></div>';
    if (!$('alGo')) return;
    $('alGo').onclick = async () => {
      if (on) { reg.showNotification('New booking · ' + peso(400), { body: 'Test alert — Court 1 · 6 PM – 7 PM', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: 'venue-test', data: { url: '/venue.html' } }); return; }
      try {
        $('alGo').disabled = true;
        if (await Notification.requestPermission() !== 'granted') return paintAlerts();
        const s = sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(window.PB_CONFIG.vapidPublicKey) });
        const j = s.toJSON();
        const { error } = await sb.rpc('dk_venue_push_save', { p_venue: V.id, p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
        toast(error ? errMsg(error) : 'Alerts are on for this phone');
      } catch (err) { toast('Couldn’t turn on alerts on this device'); }
      paintAlerts();
    };
  }

  /* ---------- sheet ---------- */
  function sheet(h) { $('bkSheet').innerHTML = h; $('bkModal').classList.remove('hidden'); $('bkSheet').querySelectorAll('[data-close]').forEach((b) => { b.onclick = closeSheet; }); }
  function closeSheet() { $('bkModal').classList.add('hidden'); $('bkSheet').innerHTML = ''; }
  $('bkModal').addEventListener('click', (e) => { if (e.target === $('bkModal')) closeSheet(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
})();
