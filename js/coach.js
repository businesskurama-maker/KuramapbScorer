/* DinkyKong Coach Booking — pickleball coaches and their trainees.
 *  /coach/<slug>   public coach page: profile, training mechanics, classes, schedules, where the class is held,
 *                  register (account or guest), pay the coach (QR or at the court), my bookings, lesson notes, reviews
 *  /coach/         coach dashboard: bookings (approve, paid, session done, notes), schedule, classes, my page,
 *                  plan & verification (₱88 / month flat, no commission), reviews */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const peso = (n) => '₱' + Number(n || 0).toLocaleString('en-PH', { maximumFractionDigits: 2 });
  const TZ = 'Asia/Manila';
  const when = (d, o) => new Date(d).toLocaleString('en-PH', Object.assign({ timeZone: TZ }, o));
  const dShort = (d) => when(d, { weekday: 'short', month: 'short', day: 'numeric' });
  const dLong = (d) => when(d, { weekday: 'long', month: 'long', day: 'numeric' });
  const tm = (d) => when(d, { hour: 'numeric', minute: '2-digit' });
  const dayKey = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
  const fromManila = (day, time) => new Date(day + 'T' + (time || '00:00') + ':00+08:00').toISOString();
  const dur = (m) => (m >= 60 ? (m / 60) + (m === 60 ? ' hour' : ' hours') : m + ' min').replace('.5 hours', '½ hours');
  function toast(t) { const e = $('chToast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 3200); }
  const ERR = {
    NEED_PHONE: 'Add your mobile number', NEED_NAME: 'Add your name', NEED_REF: 'Type the reference number of your payment', NO_CLASS: 'That class is no longer available',
    COACH_OFF: 'This coach isn’t taking bookings right now', NO_COURT_PAY: 'This coach asks for payment by QR', NO_SLOT: 'That schedule is no longer available', SLOT_PAST: 'That schedule has already started',
    ALREADY: 'You already booked this schedule', FULL: 'That schedule is full', NO_PACKAGE: 'This class has no package', RATE_LIMIT: 'Too many tries — wait a little', TOO_LATE: 'Too close to the class to cancel — message the coach',
    NOT_YET: 'You can review after your class', PENDING_EXISTS: 'You already have a payment waiting for approval', NEED_PROOF: 'Add a link or at least one photo', NOT_ALLOWED: 'Not allowed',
    dk_coaches_slug_key: 'That link is taken — try another', dk_coaches_owner_key: 'You already have a coach page', slug_check: 'Link: lowercase letters, numbers and dashes (3–40)'
  };
  const errMsg = (e) => { const m = String((e && e.message) || e || ''); const k = Object.keys(ERR).find((x) => m.includes(x)); return k ? ERR[k] : 'Something went wrong — check the internet connection'; };
  const svg = (d) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  const IC = {
    cal: svg('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),
    clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    pin: svg('<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'),
    users: svg('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>'),
    user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
    star: svg('<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>'),
    phone: svg('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.8 2z"/>'),
    mail: svg('<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 6-10 7L2 6"/>'),
    fb: svg('<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>'),
    nav: svg('<path d="m3 11 19-9-9 19-2-8-8-2z"/>'),
    check: svg('<path d="M20 6 9 17l-5-5"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    edit: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
    share: svg('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>'),
    qr: svg('<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>'),
    img: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="m21 17-5-5-8 7"/>'),
    crown: svg('<path d="m2 18 2-11 5 5 3-7 3 7 5-5 2 11z"/><path d="M4 21h16"/>'),
    book: svg('<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>'),
    whistle: svg('<circle cx="8" cy="14" r="5"/><path d="M12 11h9v4h-6M8 14h.01"/>'),
    note: svg('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>'),
    left: svg('<path d="m15 18-6-6 6-6"/>'),
    trash: svg('<path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15"/>')
  };
  const VB = '<svg class="ch-vb" viewBox="0 0 24 24" aria-label="Verified coach" role="img"><path fill="#22d3ee" d="M12 1l2.6 2.3 3.4-.5 1 3.3 3 1.7-1 3.2 1 3.2-3 1.7-1 3.3-3.4-.5L12 23l-2.6-2.3-3.4.5-1-3.3-3-1.7 1-3.2-1-3.2 3-1.7 1-3.3 3.4.5z"/><path d="M8 12l3 3 5-6" stroke="#06121a" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const DKLOGO = '/icons/dk-badge.webp';
  const COLORS = ['#39ff14', '#22d3ee', '#3b82f6', '#a855f7', '#ec4899', '#f97316', '#facc15', '#10b981', '#ef4444'];
  const LEVELS = ['Beginner', 'Beginner – Intermediate', 'Intermediate', 'Intermediate – Advanced', 'Advanced', 'All levels'];
  const stars = (n) => '<span class="ch-stars" aria-label="' + n + ' out of 5">' + [1, 2, 3, 4, 5].map((i) => '<i class="' + (i <= Math.round(n) ? 'on' : '') + '">★</i>').join('') + '</span>';
  const priceTxt = (k) => peso(k.price) + (k.price_unit === 'hour' ? ' / hour' : ' / session');

  const P = new URLSearchParams(location.search);
  const slug = (location.pathname.match(/\/coach\/([a-z0-9-]+)/) || [])[1] || P.get('s') || '';
  let sb = null, me = null, member = null, C = null;   // C = my coach row (dashboard)
  const modal = $('chModal'), sheet = $('chSheet');
  function closeModal() { modal.classList.add('hidden'); }
  modal.addEventListener('click', (e) => { if (e.target === modal || e.target.closest('[data-close]')) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.classList.contains('hidden')) closeModal(); });
  function openSheet(html) { modal.classList.remove('hidden'); sheet.innerHTML = html; sheet.scrollTop = 0; }
  const sheetHead = (t) => '<div class="bk-sh-h"><h3>' + t + '</h3><button type="button" class="bk-x" data-close aria-label="Close">✕</button></div>';
  const setBrand = (c) => document.documentElement.style.setProperty('--brand', c || '#39ff14');
  const go = (q) => { history.pushState(null, '', '/coach/' + (q ? '?' + q : '')); route(); };
  window.addEventListener('popstate', () => route());
  const TK = 'dk.coach.tokens';
  const tokens = () => { try { return JSON.parse(localStorage.getItem(TK) || '[]'); } catch (e) { return []; } };
  const addToken = (t) => { try { const a = tokens().filter((x) => x !== t); a.unshift(t); localStorage.setItem(TK, JSON.stringify(a.slice(0, 40))); } catch (e) {} };
  const f = (id, label, val, attrs) => '<label class="bk-f"><span>' + label + '</span><input id="' + id + '" value="' + esc(val == null ? '' : val) + '" ' + (attrs || '') + '></label>';
  const ta = (id, label, val, attrs) => '<label class="bk-f"><span>' + label + '</span><textarea id="' + id + '" ' + (attrs || '') + '>' + esc(val || '') + '</textarea></label>';
  function parseCoords(t) {
    t = String(t || '');
    const m = t.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || t.match(/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || t.match(/[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i) || t.match(/^\s*(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})\s*$/);
    if (!m) return null; const la = +m[1], ln = +m[2];
    return la >= -90 && la <= 90 && ln >= -180 && ln <= 180 ? [la, ln] : null;
  }
  const mapQ = (c) => (c.lat != null && c.lng != null ? c.lat + ',' + c.lng : [c.venue, c.address].filter(Boolean).join(', '));
  const dirUrl = (c) => 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(mapQ(c));

  /* ---------- boot ---------- */
  (async () => {
    try { await PBAuth.init(); } catch (e) { $('chMain').innerHTML = '<div class="bk-empty">This page needs an internet connection.</div>'; return; }
    sb = PBAuth.client; me = PBAuth.user;
    await loadMember(); paintMe();
    PBAuth.onChange(async () => { const was = me && me.id; me = PBAuth.user; if ((me && me.id) !== was) { await loadMember(); paintMe(); route(); } });
    route();
  })();
  async function loadMember() {
    member = null; C = null;
    if (!me) return;
    const [{ data }, { data: c }] = await Promise.all([sb.from('dk_members').select('id,name,handle,avatar_url').eq('id', me.id).maybeSingle(), sb.from('dk_coaches').select('*').eq('owner', me.id).maybeSingle()]);
    member = data || null; C = c || null;
  }
  function paintMe() {
    const b = $('chMe');
    if (me) { const n = (member && member.name) || (PBAuth.profile && PBAuth.profile.full_name) || me.email || 'You'; b.textContent = n.split(' ')[0].split('@')[0]; b.title = 'Signed in as ' + (me.email || ''); b.onclick = () => go(''); }
    else { b.textContent = 'Sign in'; b.onclick = () => PBAuth.signIn(location.pathname + location.search); }
  }
  function route() {
    const p = new URLSearchParams(location.search);
    if (slug) return viewPublic();
    setBrand(C && C.color); $('chLogo').src = (C && C.logo_url) || DKLOGO; $('chTitle').textContent = 'Coach'; document.title = 'Coach Booking · DinkyKong';
    if (!me) return signInWall();
    if (!C) return viewStart();
    const t = p.get('tab') || 'book';
    return ({ book: viewBookings, sched: viewSchedule, classes: viewClasses, page: viewPage, plan: viewPlan, reviews: viewReviews })[t] ? ({ book: viewBookings, sched: viewSchedule, classes: viewClasses, page: viewPage, plan: viewPlan, reviews: viewReviews })[t]() : viewBookings();
  }
  function signInWall() {
    $('chMain').innerHTML = '<section class="ch-intro"><span class="ch-eyebrow">For pickleball coaches</span><h1>Your coaching business,<br><em>booked online.</em></h1>'
      + '<p class="bk-muted">Your own page with your logo, contact and training mechanics. Trainees register with your link and pay you directly — by QR or at the court. You approve, schedule and keep notes on every student.</p>'
      + '<ul class="ch-ticks"><li>Private and group classes, per hour or per session</li><li>Packages (e.g. 5 sessions), schedules and spots left</li><li>Lesson notes, reviews and a verified coach badge</li><li><b>₱88 per month</b> flat · no commission · 7-day free trial</li></ul>'
      + '<button type="button" class="bk-btn big" id="chSign">Sign in with Google to start</button></section>';
    $('chSign').onclick = () => PBAuth.signIn('/coach/');
  }

  /* =====================================================================
   *  PUBLIC COACH PAGE  /coach/<slug>
   * ===================================================================== */
  let D = null;
  async function loadPublic() {
    const { data, error } = await sb.rpc('dk_coach_public', { p_slug: slug, p_tokens: tokens() });
    if (error) throw error; return data;
  }
  async function viewPublic() {
    try { D = await loadPublic(); } catch (e) { $('chMain').innerHTML = '<div class="bk-empty">Couldn’t load this coach. Check the internet connection.</div>'; return; }
    if (!D) { $('chMain').innerHTML = '<div class="bk-empty"><b>Coach not found</b><p>Check the link, or ask the coach for a new one.</p></div>'; return; }
    paintPublic();
  }
  function paintPublic() {
    const c = D.coach, K = D.classes || [], S = D.slots || [], R = D.reviews || [], rt = D.rating || {};
    setBrand(c.color); $('chLogo').src = c.logo_url || DKLOGO; $('chTitle').textContent = c.name; document.title = c.name + ' · Pickleball coach · DinkyKong';
    const kById = {}; K.forEach((k) => { kById[k.id] = k; });
    const off = !c.live;
    const facts = [c.levels && [IC.users, 'Teaches: ' + esc(c.levels)], c.years && [IC.star, esc(c.years) + ' years coaching'], c.languages && [IC.user, esc(c.languages)], c.certs && [IC.book, esc(c.certs)]].filter(Boolean);
    const days = {}; S.forEach((s) => { const k = dayKey(s.starts_at); (days[k] = days[k] || []).push(s); });
    const slotRow = (s) => { const k = kById[s.class_id]; if (!k) return ''; const left = Math.max(0, s.capacity - s.taken);
      return '<div class="ch-slot' + (left ? '' : ' full') + '"><div class="ch-slot-t"><b>' + tm(s.starts_at) + '</b><small>' + dur(s.minutes) + '</small></div><div class="ch-slot-m"><b>' + esc(k.title) + '</b><span>' + (k.kind === 'group' ? 'Group' : 'Private') + ' · ' + esc(s.venue || c.venue || '') + (s.note ? ' · ' + esc(s.note) : '') + '</span></div>'
        + '<div class="ch-slot-r"><small>' + (left ? left + ' spot' + (left > 1 ? 's' : '') + ' left' : 'Full') + '</small>' + (left && !off ? '<button type="button" class="bk-btn sm" data-slot="' + s.id + '">Book</button>' : '') + '</div></div>'; };
    $('chMain').innerHTML = '<section class="pl-hero br ch-hero"><div class="pl-hero-bg"></div><div class="pl-hero-in">'
      + '<div class="pl-host">' + (c.logo_url ? '<img class="pl-host-logo" src="' + esc(c.logo_url) + '" alt="">' : '<span class="pl-host-av ch-ini">' + esc(c.name.slice(0, 1)) + '</span>') + '<div><small>Pickleball coach</small><b>' + esc(c.name) + (c.verified ? ' ' + VB : '') + '</b></div></div>'
      + (c.verified ? '<span class="ch-vtag">' + VB + 'Verified coach</span>' : '')
      + '<h1>' + esc(c.tagline || ('Train with ' + c.name)) + '</h1>'
      + '<div class="pl-when">' + (rt && rt.n ? '<span>' + stars(rt.avg) + ' ' + rt.avg + ' · ' + rt.n + ' review' + (rt.n > 1 ? 's' : '') + '</span>' : '') + (c.venue ? '<span>' + IC.pin + esc(c.venue) + '</span>' : '') + (K.length ? '<span>' + IC.whistle + 'From ' + peso(Math.min.apply(null, K.map((k) => k.price))) + '</span>' : '') + '</div>'
      + '<div class="ch-acts">' + (c.phone ? '<a class="bk-btn ghost sm" href="tel:' + esc(c.phone.replace(/[^\d+]/g, '')) + '">' + IC.phone + esc(c.phone) + '</a>' : '') + (c.email ? '<a class="bk-btn ghost sm" href="mailto:' + esc(c.email) + '">' + IC.mail + 'Email</a>' : '') + (c.fb_url ? '<a class="bk-btn ghost sm" href="' + esc(c.fb_url) + '" target="_blank" rel="noopener">' + IC.fb + 'Facebook</a>' : '') + '<button type="button" class="bk-btn ghost sm" id="chShare">' + IC.share + 'Share</button></div>'
      + '</div></section>'
      + (off ? '<div class="ch-off">' + (c.mine ? 'Your page is hidden from trainees: ' + (c.published ? 'your plan has ended. <a href="/coach/?tab=plan">Renew for ₱88 a month</a>.' : 'it’s set to private. <a href="/coach/?tab=page">Publish it</a>.') : 'This coach isn’t taking online bookings right now. Contact them directly.') + '</div>' : '')
      + (c.mine ? '<div class="ch-mine">This is your coach page. <a href="/coach/">Open your dashboard ›</a></div>' : '')
      + '<div class="bk-grid pl-grid"><div class="pl-colm">'
      + (c.bio || facts.length ? '<section class="bk-card"><div class="bk-card-h"><h2>About the coach</h2></div>' + (facts.length ? '<ul class="pl-facts">' + facts.map((x) => '<li>' + x[0] + '<span>' + x[1] + '</span></li>').join('') + '</ul>' : '') + (c.bio ? '<p class="pl-notes">' + esc(c.bio) + '</p>' : '') + '</section>' : '')
      + (c.mechanics ? '<section class="bk-card"><div class="bk-card-h"><h2>Training mechanics &amp; conditions</h2></div><p class="pl-notes">' + esc(c.mechanics) + '</p></section>' : '')
      + '<section class="bk-card"><div class="bk-card-h"><h2>Classes</h2></div>' + (K.length ? '<div class="ch-classes">' + K.map((k) => '<article class="ch-class"><div class="ch-class-h"><span class="ch-kind ' + k.kind + '">' + (k.kind === 'group' ? IC.users + 'Group' : IC.user + 'Private') + '</span><b>' + esc(k.title) + '</b></div>'
          + '<div class="ch-price"><b>' + peso(k.price) + '</b><span>' + (k.price_unit === 'hour' ? 'per hour' : 'per session') + ' · ' + dur(k.minutes) + (k.kind === 'group' ? ' · up to ' + k.max_students + ' players' : '') + '</span></div>'
          + (k.level ? '<small class="ch-lv">' + esc(k.level) + '</small>' : '') + (k.description ? '<p>' + esc(k.description) + '</p>' : '')
          + (k.package_sessions && k.package_price ? '<div class="ch-pack"><span>' + IC.crown + '<b>Package:</b> ' + k.package_sessions + ' sessions for ' + peso(k.package_price) + '</span>' + (off ? '' : '<button type="button" class="bk-btn ghost sm" data-pack="' + k.id + '">Buy package</button>') + '</div>' : '')
          + '</article>').join('') + '</div>' : '<p class="bk-muted">No classes posted yet.</p>') + '</section>'
      + '<section class="bk-card" id="chSched"><div class="bk-card-h"><h2>Schedules</h2><small>' + S.length + ' upcoming</small></div>' + (S.length ? Object.keys(days).sort().map((k) => '<h3 class="ch-day">' + dLong(days[k][0].starts_at) + '</h3>' + days[k].map(slotRow).join('')).join('') : '<p class="bk-muted">No open schedules right now. Message the coach to arrange a class.</p>') + '</section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Reviews</h2>' + (rt && rt.n ? '<small>' + stars(rt.avg) + ' ' + rt.avg + ' (' + rt.n + ')</small>' : '') + '</div>' + (R.length ? R.map((r) => '<div class="ch-rev"><div>' + stars(r.stars) + '<b>' + esc(r.name || 'Trainee') + '</b><small>' + dShort(r.created_at) + '</small></div>' + (r.body ? '<p>' + esc(r.body) + '</p>' : '') + (r.reply ? '<p class="ch-reply"><b>Coach:</b> ' + esc(r.reply) + '</p>' : '') + '</div>').join('') : '<p class="bk-muted">No reviews yet.</p>') + '</section>'
      + '</div><aside class="pl-aside">'
      + '<section class="bk-card" id="chMine"></section>'
      + (mapQ(c) ? '<section class="bk-card"><div class="bk-card-h"><h2>Where the class is held</h2></div>' + (c.venue ? '<p class="ch-venue"><b>' + esc(c.venue) + '</b></p>' : '') + '<div class="bk-map"><iframe title="Map" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://maps.google.com/maps?q=' + encodeURIComponent(mapQ(c)) + '&z=16&output=embed"></iframe></div>'
        + (c.address ? '<p class="bk-loc-a">' + IC.pin + '<span>' + esc(c.address) + '</span></p>' : '') + '<a class="bk-btn wide" href="' + esc(dirUrl(c)) + '" target="_blank" rel="noopener">' + IC.nav + 'Get directions</a></section>' : '')
      + '<section class="bk-card"><div class="bk-card-h"><h2>Coach</h2></div><div class="pl-org">' + (c.logo_url ? '<span class="pl-av lg"><img src="' + esc(c.logo_url) + '" alt=""></span>' : '') + '<div><b>' + esc(c.name) + (c.verified ? ' ' + VB : '') + '</b>' + (D.owner_member && D.owner_member.handle ? '<small>@' + esc(D.owner_member.handle) + '</small>' : '') + '</div></div>'
        + '<div class="ch-contact">' + (c.phone ? '<a href="tel:' + esc(c.phone.replace(/[^\d+]/g, '')) + '">' + IC.phone + esc(c.phone) + '</a>' : '') + (c.email ? '<a href="mailto:' + esc(c.email) + '">' + IC.mail + esc(c.email) + '</a>' : '') + (c.fb_url ? '<a href="' + esc(c.fb_url) + '" target="_blank" rel="noopener">' + IC.fb + 'Facebook page</a>' : '') + '</div></section>'
      + '</aside></div>';
    paintMine();
    document.querySelectorAll('[data-slot]').forEach((b) => { b.onclick = () => { const s = S.find((x) => x.id === b.dataset.slot); openBook(kById[s.class_id], s, false); }; });
    document.querySelectorAll('[data-pack]').forEach((b) => { b.onclick = () => openBook(kById[b.dataset.pack], null, true); });
    $('chShare').onclick = () => share(location.origin + '/coach/' + c.slug, 'Train with ' + c.name + ' — book a pickleball class');
  }
  function paintMine() {
    const box = $('chMine'); if (!box) return;
    const M = D.mine || [];
    if (!M.length) { box.innerHTML = '<div class="bk-card-h"><h2>My classes</h2></div><p class="bk-muted">Pick a schedule to book a class' + (me ? '' : ', or <button type="button" class="bk-link" id="chSign2">sign in</button> to keep your bookings and lesson notes') + '.</p>'; const s2 = $('chSign2'); if (s2) s2.onclick = () => PBAuth.signIn(location.pathname); return; }
    const ST = { pending: ['pend', 'Waiting for the coach'], confirmed: ['ok', 'Confirmed'], done: ['ok', 'Completed'], rejected: ['bad', 'Not accepted'] };
    box.innerHTML = '<div class="bk-card-h"><h2>My classes</h2></div>' + M.map((b) => { const st = ST[b.status] || ['pend', b.status];
      const canReview = !b.reviewed && (b.status === 'done' || b.sessions_used > 0 || (b.status === 'confirmed' && b.slot_at && new Date(b.slot_at) < new Date()));
      return '<div class="pl-me ' + st[0] + ' ch-mb"><b>' + esc(st[1]) + '</b><span>' + esc(b.class_title || 'Class') + ' · ' + (b.kind === 'package' ? b.sessions_used + ' of ' + b.sessions_total + ' sessions used' : (b.slot_at ? dShort(b.slot_at) + ', ' + tm(b.slot_at) : '')) + '</span>'
        + '<p>' + peso(b.amount) + ' · ' + (b.paid ? 'paid' : b.method === 'court' ? 'pay at the court' : 'QR payment — the coach is checking it') + '</p>'
        + (b.coach_notes ? '<div class="ch-note">' + IC.note + '<div><small>Coach’s notes</small><p>' + esc(b.coach_notes) + '</p></div></div>' : '')
        + '<div class="ch-mb-a">' + (['pending', 'confirmed'].includes(b.status) ? '<button type="button" class="bk-link" data-cancel="' + b.token + '">Cancel</button>' : '') + (canReview ? '<button type="button" class="bk-btn sm" data-review="' + b.token + '">' + IC.star + 'Rate this coach</button>' : b.reviewed ? '<small>✓ Reviewed</small>' : '') + '</div></div>'; }).join('');
    box.querySelectorAll('[data-cancel]').forEach((x) => { x.onclick = async () => { if (!confirm('Cancel this booking?')) return; const { error } = await sb.rpc('dk_coach_cancel', { p_token: x.dataset.cancel }); if (error) return toast(errMsg(error)); toast('Booking cancelled'); D = await loadPublic(); paintPublic(); }; });
    box.querySelectorAll('[data-review]').forEach((x) => { x.onclick = () => openReview(x.dataset.review); });
  }
  function openReview(token) {
    let n = 5;
    openSheet(sheetHead('Rate your coach') + '<form class="bk-form" id="rvF"><div class="ch-rate" id="rvS">' + [1, 2, 3, 4, 5].map((i) => '<button type="button" data-s="' + i + '" class="on" aria-label="' + i + ' stars">★</button>').join('') + '</div>'
      + ta('rvB', 'What was the class like? (optional)', '', 'maxlength="600" rows="4" placeholder="Drills, feedback, how much you improved…"') + '<button type="submit" class="bk-btn wide">Post review</button></form>');
    const paint = () => $('rvS').querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.s <= n));
    $('rvS').onclick = (e) => { const b = e.target.closest('[data-s]'); if (b) { n = +b.dataset.s; paint(); } };
    $('rvF').onsubmit = async (e) => { e.preventDefault(); const { error } = await sb.rpc('dk_coach_review', { p_token: token, p_stars: n, p_body: $('rvB').value }); if (error) return toast(errMsg(error)); closeModal(); toast('Thanks for your review!'); D = await loadPublic(); paintPublic(); };
  }
  function openBook(k, s, pack) {
    if (!k) return;
    const c = D.coach, hasQr = !!(c.pay_qr_url || c.pay_number);
    let method = hasQr ? 'qr' : 'court';
    const amount = pack ? k.package_price : (k.price_unit === 'hour' ? Math.round(k.price * s.minutes / 60 * 100) / 100 : k.price);
    const nm = (member && member.name) || '';
    let saved = {}; try { saved = JSON.parse(localStorage.getItem('dk.coach.me') || '{}'); } catch (e) {}
    openSheet(sheetHead(pack ? 'Buy a package' : 'Book a class')
      + '<form class="bk-form" id="bkF" novalidate><div class="bk-sh-sum"><div><b>' + esc(k.title) + '</b><span>' + (pack ? k.package_sessions + ' sessions · ' + dur(k.minutes) + ' each · the coach schedules them with you' : dLong(s.starts_at) + ' · ' + tm(s.starts_at) + ' · ' + dur(s.minutes)) + '</span><span>' + (k.kind === 'group' ? 'Group class' : 'Private session') + ' · ' + esc((s && s.venue) || c.venue || '') + '</span></div><strong>' + peso(amount) + '</strong></div>'
      + (me ? '' : '<p class="pl-signin-hint">Have a DinkyKong account? <button type="button" class="bk-link" id="bkSign">Sign in</button> to keep your lesson notes. Or register as a guest:</p>')
      + f('bkName', 'Name', nm || saved.name || '', 'maxlength="60" required autocomplete="name"')
      + '<div class="pl-row2">' + f('bkPhone', 'Mobile number', saved.phone || '', 'maxlength="30" inputmode="tel" autocomplete="tel" placeholder="09XX XXX XXXX"' + (me ? '' : ' required')) + f('bkEmail', 'Email (optional)', saved.email || (me && me.email) || '', 'type="email" maxlength="80" autocomplete="email"') + '</div>'
      + '<label class="bk-f"><span>Your level</span><select id="bkLevel"><option>New to pickleball</option>' + LEVELS.slice(0, 5).map((l) => '<option' + (l === saved.level ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></label>'
      + ta('bkNote', 'Anything the coach should know? (optional)', '', 'maxlength="300" rows="2" placeholder="Goals, injuries, preferred days…"')
      + '<fieldset class="bk-pay"><legend>Payment</legend>'
      + (hasQr ? '<label class="bk-po"><input type="radio" name="bkPay" value="qr"' + (method === 'qr' ? ' checked' : '') + '><span><b>Pay now by QR</b><small>GCash, Maya or any bank app — then type the reference</small></span></label>' : '')
      + (c.allow_court_pay ? '<label class="bk-po"><input type="radio" name="bkPay" value="court"' + (method === 'court' ? ' checked' : '') + '><span><b>Pay at the court</b><small>The coach approves your slot</small></span></label>' : '')
      + '</fieldset><div id="bkQr" class="' + (method === 'qr' ? '' : 'hidden') + '"><div class="bk-qr">' + (c.pay_qr_url ? '<img src="' + esc(c.pay_qr_url) + '" alt="Coach payment QR">' : '<div></div>')
      + '<div class="bk-qr-t"><small>' + esc(c.pay_name || c.name) + (c.pay_number ? ' · ' + esc(c.pay_number) : '') + '</small><b>' + peso(amount) + '</b><span>Pay exactly this amount</span></div>'
      + f('bkRef', 'Reference number', '', 'maxlength="40" inputmode="numeric" placeholder="From your payment receipt"') + '</div></div>'
      + '<button type="submit" class="bk-btn wide" id="bkGo">' + (pack ? 'Buy package' : 'Book this class') + '</button>'
      + '<p class="bk-fine">The coach confirms your booking. Payment goes straight to the coach — DinkyKong takes no commission.</p></form>');
    if (!me) $('bkSign').onclick = () => PBAuth.signIn(location.pathname);
    sheet.querySelectorAll('input[name="bkPay"]').forEach((r) => { r.onchange = () => { method = r.value; $('bkQr').classList.toggle('hidden', method !== 'qr'); }; });
    $('bkF').onsubmit = async (e) => {
      e.preventDefault();
      const v = { name: $('bkName').value.trim(), phone: $('bkPhone').value.trim(), email: $('bkEmail').value.trim(), level: $('bkLevel').value };
      if (!v.name) return toast(ERR.NEED_NAME); if (!me && !v.phone) return toast(ERR.NEED_PHONE);
      const ref = method === 'qr' ? $('bkRef').value.trim() : null; if (method === 'qr' && !ref) return toast(ERR.NEED_REF);
      $('bkGo').disabled = true;
      const { data, error } = await sb.rpc('dk_coach_book', { p_class: k.id, p_slot: s ? s.id : null, p_package: !!pack, p_name: v.name, p_phone: v.phone, p_email: v.email, p_level: v.level, p_note: $('bkNote').value.trim(), p_method: method, p_ref: ref });
      $('bkGo').disabled = false;
      if (error) return toast(errMsg(error));
      try { localStorage.setItem('dk.coach.me', JSON.stringify(v)); } catch (x) {}
      if (data && data.token) addToken(data.token);
      closeModal(); toast('Booked! The coach will confirm your slot.');
      D = await loadPublic(); paintPublic(); const mb = $('chMine'); if (mb) mb.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
  }
  async function share(url, text) {
    if (navigator.share) { try { await navigator.share({ title: text, url }); return; } catch (e) { return; } }
    try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch (e) { prompt('Copy this link:', url); }
  }

  /* =====================================================================
   *  COACH DASHBOARD  /coach/
   * ===================================================================== */
  const live = () => C && C.published && (new Date(C.trial_until) > new Date() || (C.paid_until && new Date(C.paid_until).getTime() + 2 * 86400e3 > Date.now()));
  const TABS = [['book', 'Bookings', IC.cal], ['sched', 'Schedule', IC.clock], ['classes', 'Classes', IC.whistle], ['page', 'My page', IC.edit], ['plan', 'Plan & badge', IC.crown], ['reviews', 'Reviews', IC.star]];
  function head(on, title, sub, act) {
    setBrand(C.color);
    const until = C.paid_until && new Date(C.paid_until) > new Date(C.trial_until) ? C.paid_until : C.trial_until, trial = !C.paid_until || new Date(C.trial_until) >= new Date(C.paid_until);
    const days = Math.ceil((new Date(until) - Date.now()) / 86400e3);
    return '<div class="pl-head"><div><h1>' + title + '</h1><p class="bk-muted">' + sub + '</p></div>' + (act || '<a class="bk-btn ghost" href="/coach/' + esc(C.slug) + '" target="_blank" rel="noopener">View my page</a>') + '</div>'
      + '<nav class="pl-tabs ch-tabs">' + TABS.map((t) => '<button type="button" data-t="' + t[0] + '"' + (t[0] === on ? ' class="on"' : '') + '>' + t[2] + t[1] + '</button>').join('') + '</nav>'
      + (live() ? (days <= 5 ? '<div class="ch-off">' + (trial ? 'Free trial' : 'Your plan') + ' ends in ' + Math.max(0, days) + ' day' + (days === 1 ? '' : 's') + '. <a href="/coach/?tab=plan">Renew for ₱88 a month</a>.</div>' : '') : '<div class="ch-off">Your page is hidden from trainees — ' + (C.published ? 'your plan has ended. <a href="/coach/?tab=plan">Renew for ₱88 a month</a>.' : 'it’s set to private in My page.') + '</div>');
  }
  const bindTabs = () => document.querySelectorAll('.ch-tabs [data-t]').forEach((b) => { b.onclick = () => go(b.dataset.t === 'book' ? '' : 'tab=' + b.dataset.t); });

  /* ---------- onboarding ---------- */
  function viewStart() {
    const nm = (member && member.name) || (PBAuth.profile && PBAuth.profile.full_name) || '';
    const base = String(nm || 'coach').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28) || 'coach';
    $('chMain').innerHTML = '<section class="ch-intro"><span class="ch-eyebrow">Coach Booking</span><h1>Set up your<br><em>coach page.</em></h1><p class="bk-muted">7-day free trial, then ₱88 per month. No commission — trainees pay you directly.</p>'
      + '<form class="bk-form ch-start" id="stF">' + f('stName', 'Coach or academy name', nm, 'maxlength="60" required placeholder="e.g. Coach Archie Pickleball"')
      + '<label class="bk-f"><span>Your page link</span><div class="pl-slug"><em>dinkykong.pro/coach/</em><input id="stSlug" maxlength="40" value="' + esc(base) + '"></div></label>'
      + '<div class="pl-row2">' + f('stPhone', 'Contact number', '', 'maxlength="30" inputmode="tel" placeholder="0917 123 4567"') + f('stEmail', 'Email', (me && me.email) || '', 'type="email" maxlength="80"') + '</div>'
      + '<button type="submit" class="bk-btn wide big" id="stGo">Create my coach page</button></form></section>';
    $('stSlug').oninput = (e) => { e.target.value = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''); };
    $('stF').onsubmit = async (e) => {
      e.preventDefault();
      const row = { owner: me.id, name: $('stName').value.trim(), slug: $('stSlug').value.trim(), phone: $('stPhone').value.trim() || null, email: $('stEmail').value.trim() || null, logo_url: (member && member.avatar_url) || null };
      if (row.name.length < 2) return toast('Add your coach name'); if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(row.slug)) return toast(ERR.slug_check);
      $('stGo').disabled = true;
      const { data, error } = await sb.from('dk_coaches').insert(row).select().single();
      $('stGo').disabled = false;
      if (error) return toast(errMsg(error));
      C = data; toast('Your coach page is ready — add a class next'); go('tab=classes');
    };
  }

  /* ---------- bookings ---------- */
  let bFilter = 'pending';
  async function viewBookings() {
    $('chMain').innerHTML = head('book', C.name, 'Approve trainees, track payments and keep notes on every student.') + '<div id="bkKpis" class="pl-kps"></div><section class="bk-card"><div class="bk-card-h"><h2>Bookings</h2><div class="pl-filt" id="bkFilt">'
      + [['pending', 'To approve'], ['upcoming', 'Upcoming'], ['packages', 'Packages'], ['past', 'Past'], ['all', 'All']].map((x) => '<button type="button" data-f="' + x[0] + '"' + (x[0] === bFilter ? ' class="on"' : '') + '>' + x[1] + '</button>').join('') + '</div></div><div id="bkList"><div class="bk-loading"><span></span></div></div></section>';
    bindTabs();
    const { data, error } = await sb.from('dk_coach_bookings').select('*').eq('coach_id', C.id).order('created_at', { ascending: false }).limit(500);
    if (error) { $('bkList').innerHTML = '<p class="bk-muted">' + esc(errMsg(error)) + '</p>'; return; }
    const B = data || [], now = Date.now(), mStart = new Date(dayKey(new Date()).slice(0, 8) + '01T00:00:00+08:00').getTime();
    const earn = B.filter((b) => b.paid && new Date(b.updated_at || b.created_at).getTime() >= mStart).reduce((a, b) => a + Number(b.amount), 0);
    const students = new Set(B.filter((b) => ['confirmed', 'done'].includes(b.status)).map((b) => (b.member_id || b.phone || b.name))).size;
    $('bkKpis').innerHTML = [[B.filter((b) => b.status === 'pending').length, 'To approve', 'y'], [B.filter((b) => b.status === 'confirmed' && b.slot_at && new Date(b.slot_at) > now).length, 'Upcoming classes', 'g'], [students, 'Students', ''], [peso(earn), 'Paid this month', '']]
      .map((k) => '<div class="pl-kp ' + k[2] + '"><b>' + k[0] + '</b><span>' + k[1] + '</span></div>').join('');
    const paint = () => {
      const L = B.filter((b) => bFilter === 'all' ? b.status !== 'cancelled' : bFilter === 'pending' ? b.status === 'pending' : bFilter === 'upcoming' ? b.status === 'confirmed' && b.kind === 'single' && b.slot_at && new Date(b.slot_at) > now - 3600e3
        : bFilter === 'packages' ? b.kind === 'package' && ['confirmed', 'pending'].includes(b.status) : ['done', 'rejected', 'cancelled'].includes(b.status) || (b.kind === 'single' && b.slot_at && new Date(b.slot_at) < now - 3600e3));
      if (bFilter === 'upcoming') L.sort((a, b) => new Date(a.slot_at) - new Date(b.slot_at));
      const pill = { pending: ['pend', 'To approve'], confirmed: ['ok', 'Confirmed'], done: ['ok', 'Completed'], rejected: ['bad', 'Rejected'], cancelled: ['bad', 'Cancelled'] };
      $('bkList').innerHTML = L.length ? '<div class="ch-bks">' + L.map((b) => { const p = pill[b.status] || ['pend', b.status];
        return '<div class="ch-bk" data-id="' + b.id + '"><div class="ch-bk-m"><div class="ch-bk-n"><b>' + esc(b.name) + '</b><i class="pl-pill ' + p[0] + '">' + p[1] + '</i>' + (b.paid ? '<i class="pl-pill ok">Paid</i>' : '') + '</div>'
          + '<span>' + esc(b.class_title || 'Class') + ' · ' + (b.kind === 'package' ? 'Package · ' + b.sessions_used + '/' + b.sessions_total + ' used' : (b.slot_at ? dShort(b.slot_at) + ', ' + tm(b.slot_at) : '')) + '</span>'
          + '<span>' + peso(b.amount) + ' · ' + (b.method === 'court' ? 'Pay at the court' : 'QR' + (b.pay_ref ? ' · Ref <b>' + esc(b.pay_ref) + '</b>' : '')) + (b.phone ? ' · <a href="tel:' + esc(b.phone.replace(/[^\d+]/g, '')) + '">' + esc(b.phone) + '</a>' : '') + (b.level ? ' · ' + esc(b.level) : '') + '</span>'
          + (b.note ? '<small class="ch-bk-note">“' + esc(b.note) + '”</small>' : '') + (b.coach_notes ? '<small class="ch-bk-cn">' + IC.note + esc(b.coach_notes) + '</small>' : '') + '</div>'
          + '<div class="ch-bk-a">' + (b.status === 'pending' ? '<button type="button" class="bk-btn sm" data-a="ok">' + (b.method === 'qr' && !b.paid ? 'Paid · approve' : 'Approve') + '</button><button type="button" class="bk-btn ghost sm" data-a="no">Reject</button>' : '')
          + (['confirmed'].includes(b.status) && b.kind === 'package' && b.sessions_used < b.sessions_total ? '<button type="button" class="bk-btn sm" data-a="use">Session done (' + (b.sessions_used + 1) + '/' + b.sessions_total + ')</button>' : '')
          + (b.status === 'confirmed' && b.kind === 'single' ? '<button type="button" class="bk-btn ghost sm" data-a="done">Mark done</button>' : '')
          + (['confirmed', 'done'].includes(b.status) && !b.paid ? '<button type="button" class="bk-btn ghost sm" data-a="paid">Mark paid</button>' : '')
          + (['confirmed', 'done', 'pending'].includes(b.status) ? '<button type="button" class="bk-btn ghost sm" data-a="note">' + IC.note + 'Notes</button>' : '') + '</div></div>'; }).join('') + '</div>'
        : '<div class="bk-empty pl-empty"><b>' + ({ pending: 'Nothing to approve', upcoming: 'No upcoming classes', packages: 'No active packages', past: 'No past classes yet', all: 'No bookings yet' })[bFilter] + '</b><p>Share your page so trainees can book: <a href="/coach/' + esc(C.slug) + '" target="_blank" rel="noopener">dinkykong.pro/coach/' + esc(C.slug) + '</a></p></div>';
    };
    paint();
    $('bkFilt').onclick = (e) => { const b = e.target.closest('[data-f]'); if (!b) return; bFilter = b.dataset.f; $('bkFilt').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); paint(); };
    $('bkList').onclick = async (e) => {
      const btn = e.target.closest('[data-a]'); if (!btn) return; const id = btn.closest('[data-id]').dataset.id, b = B.find((x) => x.id === id), a = btn.dataset.a;
      if (a === 'note') return openNote(b, viewBookings);
      const patch = a === 'ok' ? { status: 'confirmed', paid: b.method === 'qr' ? true : b.paid } : a === 'no' ? { status: 'rejected' } : a === 'paid' ? { paid: true } : a === 'done' ? { status: 'done' }
        : { sessions_used: b.sessions_used + 1, status: b.sessions_used + 1 >= b.sessions_total ? 'done' : 'confirmed' };
      if (a === 'no' && !confirm('Reject ' + b.name + '’s booking?')) return;
      btn.disabled = true; patch.updated_at = new Date().toISOString();
      const { error } = await sb.from('dk_coach_bookings').update(patch).eq('id', id); if (error) { btn.disabled = false; return toast(errMsg(error)); }
      Object.assign(b, patch); toast(a === 'ok' ? b.name + ' is confirmed' : a === 'use' ? 'Session recorded' : 'Saved'); paint();
    };
  }
  function openNote(b, after) {
    openSheet(sheetHead('Notes for ' + esc(b.name)) + '<form class="bk-form" id="ntF"><p class="bk-muted">Your trainee sees these notes in “My classes” on your page — what you worked on, drills to practise, next goals.</p>'
      + ta('ntB', 'Lesson notes', b.coach_notes || '', 'maxlength="1200" rows="7" placeholder="Worked on: third-shot drop, dinking patience.\nHomework: 50 cross-court dinks a day.\nNext: transition zone footwork."') + '<button type="submit" class="bk-btn wide">Save notes</button></form>');
    $('ntF').onsubmit = async (e) => { e.preventDefault(); const { error } = await sb.from('dk_coach_bookings').update({ coach_notes: $('ntB').value.trim() || null, updated_at: new Date().toISOString() }).eq('id', b.id); if (error) return toast(errMsg(error)); closeModal(); toast('Notes saved'); after(); };
  }

  /* ---------- schedule ---------- */
  async function viewSchedule() {
    $('chMain').innerHTML = head('sched', 'Schedule', 'Post the dates and times trainees can book.') + '<div class="bk-grid pl-grid"><div class="pl-colm"><section class="bk-card"><div class="bk-card-h"><h2>Upcoming schedules</h2></div><div id="scList"><div class="bk-loading"><span></span></div></div></section></div><aside class="pl-aside"><section class="bk-card" id="scAdd"></section></aside></div>';
    bindTabs();
    const [{ data: K }, { data: S }, { data: B }] = await Promise.all([sb.from('dk_coach_classes').select('*').eq('coach_id', C.id).eq('active', true).order('sort'), sb.from('dk_coach_slots').select('*').eq('coach_id', C.id).gte('starts_at', new Date(Date.now() - 6 * 3600e3).toISOString()).order('starts_at').limit(300),
      sb.from('dk_coach_bookings').select('slot_id,name,status').eq('coach_id', C.id).in('status', ['pending', 'confirmed', 'done']).not('slot_id', 'is', null)]);
    const kById = {}; (K || []).forEach((k) => { kById[k.id] = k; });
    if (!(K || []).length) { $('scAdd').innerHTML = '<div class="bk-card-h"><h2>Add schedules</h2></div><p class="bk-muted">Create a class first — then post its schedules here.</p><button type="button" class="bk-btn wide" id="scToK">' + IC.plus + 'Create a class</button>'; $('scToK').onclick = () => go('tab=classes'); }
    else {
      const k0 = K[0], tmr = dayKey(new Date(Date.now() + 86400e3));
      $('scAdd').innerHTML = '<div class="bk-card-h"><h2>Add schedules</h2></div><form class="bk-form" id="scF"><label class="bk-f"><span>Class</span><select id="scK">' + K.map((k) => '<option value="' + k.id + '">' + esc(k.title) + ' · ' + (k.kind === 'group' ? 'Group' : 'Private') + '</option>').join('') + '</select></label>'
        + '<div class="pl-row2">' + f('scDay', 'Date', tmr, 'type="date" required') + f('scT', 'Start time', '07:00', 'type="time" required') + '</div>'
        + '<div class="pl-row2">' + f('scMin', 'Minutes', k0.minutes, 'type="number" min="15" max="480" step="15" inputmode="numeric"') + f('scCap', 'Slots (players)', k0.max_students, 'type="number" min="1" max="60" inputmode="numeric"') + '</div>'
        + f('scVenue', 'Court / venue', C.venue || '', 'maxlength="80" placeholder="Where this class is held"') + f('scNote', 'Note (optional)', '', 'maxlength="80" placeholder="e.g. Bring your own paddle"')
        + '<label class="bk-f"><span>Repeat every week</span><select id="scRep"><option value="1">No — just this date</option>' + [2, 3, 4, 6, 8, 12].map((n) => '<option value="' + n + '">For ' + n + ' weeks</option>').join('') + '</select></label>'
        + '<button type="submit" class="bk-btn wide" id="scGo">' + IC.plus + 'Add schedule</button></form>';
      $('scK').onchange = () => { const k = kById[$('scK').value]; $('scMin').value = k.minutes; $('scCap').value = k.max_students; };
      $('scF').onsubmit = async (e) => {
        e.preventDefault(); const k = kById[$('scK').value], rep = +$('scRep').value, t0 = new Date(fromManila($('scDay').value, $('scT').value)).getTime();
        if (!$('scDay').value || isNaN(t0)) return toast('Pick a date and time'); if (t0 < Date.now()) return toast('Pick a time in the future');
        const cap = k.kind === 'private' ? Math.max(1, +$('scCap').value || 1) : Math.max(1, +$('scCap').value || k.max_students);
        const rows = Array.from({ length: rep }, (_, i) => ({ coach_id: C.id, class_id: k.id, starts_at: new Date(t0 + i * 7 * 86400e3).toISOString(), minutes: +$('scMin').value || k.minutes, capacity: cap, venue: $('scVenue').value.trim() || null, note: $('scNote').value.trim() || null }));
        $('scGo').disabled = true; const { error } = await sb.from('dk_coach_slots').insert(rows); $('scGo').disabled = false;
        if (error) return toast(errMsg(error)); toast(rows.length > 1 ? rows.length + ' schedules added' : 'Schedule added'); viewSchedule();
      };
    }
    const byS = {}; (B || []).forEach((b) => { (byS[b.slot_id] = byS[b.slot_id] || []).push(b); });
    const L = (S || []).filter((s) => s.status === 'open'), days = {}; L.forEach((s) => { const k = dayKey(s.starts_at); (days[k] = days[k] || []).push(s); });
    $('scList').innerHTML = L.length ? Object.keys(days).sort().map((d) => '<h3 class="ch-day">' + dLong(days[d][0].starts_at) + '</h3>' + days[d].map((s) => { const k = kById[s.class_id], who = byS[s.id] || [];
      return '<div class="ch-slot" data-id="' + s.id + '"><div class="ch-slot-t"><b>' + tm(s.starts_at) + '</b><small>' + dur(s.minutes) + '</small></div><div class="ch-slot-m"><b>' + esc(k ? k.title : 'Class') + '</b><span>' + who.length + ' / ' + s.capacity + ' booked' + (who.length ? ' · ' + who.map((w) => esc(w.name)).join(', ') : '') + (s.venue ? ' · ' + esc(s.venue) : '') + '</span></div>'
        + '<div class="ch-slot-r"><button type="button" class="bk-x" data-del title="Cancel this schedule" aria-label="Cancel this schedule">' + IC.trash + '</button></div></div>'; }).join('')).join('')
      : '<div class="bk-empty pl-empty"><b>No schedules yet</b><p>Add dates and times on the right — use “Repeat every week” for regular classes.</p></div>';
    $('scList').onclick = async (e) => { const b = e.target.closest('[data-del]'); if (!b) return; const id = b.closest('[data-id]').dataset.id, n = (byS[id] || []).length;
      if (!confirm(n ? 'Cancel this schedule? ' + n + ' trainee' + (n > 1 ? 's are' : ' is') + ' booked — message them first.' : 'Remove this schedule?')) return;
      const { error } = n ? await sb.from('dk_coach_slots').update({ status: 'cancelled' }).eq('id', id) : await sb.from('dk_coach_slots').delete().eq('id', id); if (error) return toast(errMsg(error)); toast('Schedule removed'); viewSchedule(); };
  }

  /* ---------- classes ---------- */
  async function viewClasses() {
    $('chMain').innerHTML = head('classes', 'Classes', 'Private or group, priced per hour or per session — with optional packages.', '<button type="button" class="bk-btn" id="kNew">' + IC.plus + 'New class</button>') + '<div id="kList"><div class="bk-loading"><span></span></div></div>';
    bindTabs(); $('kNew').onclick = () => openClass(null);
    const { data } = await sb.from('dk_coach_classes').select('*').eq('coach_id', C.id).order('sort').order('created_at');
    const K = data || [];
    $('kList').innerHTML = K.length ? '<div class="ch-classes">' + K.map((k) => '<article class="ch-class' + (k.active ? '' : ' off') + '" data-id="' + k.id + '"><div class="ch-class-h"><span class="ch-kind ' + k.kind + '">' + (k.kind === 'group' ? IC.users + 'Group' : IC.user + 'Private') + '</span><b>' + esc(k.title) + '</b>' + (k.active ? '' : '<i class="pl-pill bad">Hidden</i>') + '</div>'
        + '<div class="ch-price"><b>' + peso(k.price) + '</b><span>' + (k.price_unit === 'hour' ? 'per hour' : 'per session') + ' · ' + dur(k.minutes) + (k.kind === 'group' ? ' · up to ' + k.max_students : '') + '</span></div>'
        + (k.package_sessions && k.package_price ? '<div class="ch-pack"><span>' + IC.crown + k.package_sessions + ' sessions for ' + peso(k.package_price) + '</span></div>' : '') + (k.description ? '<p>' + esc(k.description) + '</p>' : '')
        + '<button type="button" class="bk-btn ghost sm" data-edit>' + IC.edit + 'Edit</button></article>').join('') + '</div>'
      : '<div class="bk-empty pl-empty"><b>No classes yet</b><p>Start with your most popular one — e.g. “Private session, ₱500 per hour” or “Beginner clinic, group of 8”.</p><button type="button" class="bk-btn" id="kNew2">' + IC.plus + 'Create a class</button></div>';
    const n2 = $('kNew2'); if (n2) n2.onclick = () => openClass(null);
    $('kList').onclick = (e) => { const b = e.target.closest('[data-edit]'); if (b) openClass(K.find((k) => k.id === b.closest('[data-id]').dataset.id)); };
  }
  function openClass(k) {
    const d = k || { title: '', kind: 'private', price: 500, price_unit: 'hour', minutes: 60, max_students: 1, level: 'All levels', description: '', package_sessions: null, package_price: null, active: true };
    openSheet(sheetHead(k ? 'Edit class' : 'New class') + '<form class="bk-form" id="kF" novalidate>' + f('kTitle', 'Class name', d.title, 'maxlength="60" required placeholder="e.g. Private session, Beginner clinic, Drills & strategy"')
      + '<div class="bk-f"><span>Class type</span><div class="ch-seg" id="kKind"><button type="button" data-v="private"' + (d.kind === 'private' ? ' class="on"' : '') + '>' + IC.user + 'Private</button><button type="button" data-v="group"' + (d.kind === 'group' ? ' class="on"' : '') + '>' + IC.users + 'Group</button></div></div>'
      + '<div class="pl-row2">' + f('kPrice', 'Price (₱)', d.price, 'type="number" min="0" step="1" inputmode="decimal"') + '<label class="bk-f"><span>Charged</span><select id="kUnit"><option value="hour"' + (d.price_unit === 'hour' ? ' selected' : '') + '>Per hour</option><option value="session"' + (d.price_unit === 'session' ? ' selected' : '') + '>Per session</option></select></label></div>'
      + '<div class="pl-row2">' + f('kMin', 'Length (minutes)', d.minutes, 'type="number" min="15" max="480" step="15" inputmode="numeric"') + f('kMax', 'Max players', d.max_students, 'type="number" min="1" max="60" inputmode="numeric"' + (d.kind === 'private' ? ' disabled' : '')) + '</div>'
      + '<label class="bk-f"><span>Level</span><select id="kLevel">' + LEVELS.map((l) => '<option' + (l === d.level ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></label>'
      + ta('kDesc', 'What’s covered (optional)', d.description, 'maxlength="500" rows="3" placeholder="Serve & return, third-shot drop, dinking, positioning…"')
      + '<div class="ch-packf"><b>' + IC.crown + 'Package (optional)</b><div class="pl-row2">' + f('kPS', 'Sessions', d.package_sessions || '', 'type="number" min="2" max="50" inputmode="numeric" placeholder="e.g. 5"') + f('kPP', 'Package price (₱)', d.package_price || '', 'type="number" min="0" inputmode="decimal" placeholder="e.g. 2,250"') + '</div></div>'
      + '<label class="pl-check"><input type="checkbox" id="kAct"' + (d.active ? ' checked' : '') + '><span>Show this class on my page</span></label>'
      + '<button type="submit" class="bk-btn wide" id="kGo">' + (k ? 'Save class' : 'Create class') + '</button>' + (k ? '<button type="button" class="bk-btn ghost wide sm danger" id="kDel">Delete class</button>' : '') + '</form>');
    let kind = d.kind;
    $('kKind').onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; kind = b.dataset.v; $('kKind').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); $('kMax').disabled = kind === 'private'; if (kind === 'private') $('kMax').value = 1; else if (+$('kMax').value < 2) $('kMax').value = 8; };
    $('kF').onsubmit = async (e) => {
      e.preventDefault();
      const ps = +$('kPS').value || null, pp = $('kPP').value === '' ? null : +$('kPP').value;
      const row = { coach_id: C.id, title: $('kTitle').value.trim(), kind, price: +$('kPrice').value || 0, price_unit: $('kUnit').value, minutes: Math.min(480, Math.max(15, +$('kMin').value || 60)), max_students: kind === 'private' ? 1 : Math.min(60, Math.max(2, +$('kMax').value || 8)),
        level: $('kLevel').value, description: $('kDesc').value.trim() || null, package_sessions: ps && pp != null ? ps : null, package_price: ps && pp != null ? pp : null, active: $('kAct').checked };
      if (row.title.length < 2) return toast('Name the class');
      $('kGo').disabled = true; const { error } = k ? await sb.from('dk_coach_classes').update(row).eq('id', k.id) : await sb.from('dk_coach_classes').insert(row); $('kGo').disabled = false;
      if (error) return toast(errMsg(error)); closeModal(); toast(k ? 'Class saved' : 'Class created — now add its schedules'); if (k) viewClasses(); else go('tab=sched');
    };
    if (k) $('kDel').onclick = async () => { if (!confirm('Delete “' + k.title + '” and its schedules? Past bookings stay in your list.')) return; const { error } = await sb.from('dk_coach_classes').delete().eq('id', k.id); if (error) return toast(errMsg(error)); closeModal(); toast('Class deleted'); viewClasses(); };
  }

  /* ---------- my page (profile, branding, mechanics, court, payment) ---------- */
  function viewPage() {
    const d = Object.assign({}, C);
    $('chMain').innerHTML = head('page', 'My page', 'Your logo, contact, training mechanics, where you teach and how trainees pay you.')
      + '<form id="pgF" class="pl-ed" novalidate><div class="pl-ed-col">'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Coach profile</h2></div><div class="pl-brand"><button type="button" class="pl-logo-up" id="pgLogo">' + (d.logo_url ? '<img src="' + esc(d.logo_url) + '" alt="">' : IC.img + '<small>Your logo</small>') + '</button><div class="pl-brand-f">'
      + f('pgName', 'Coach or academy name', d.name, 'maxlength="60" required') + f('pgTag', 'Headline', d.tagline, 'maxlength="90" placeholder="e.g. Level up your dinks in 4 weeks"') + '</div></div>'
      + '<div class="bk-f"><span>Brand colour</span><div class="pl-colors" id="pgColors">' + COLORS.map((c) => '<button type="button" data-c="' + c + '" style="--c:' + c + '"' + (c === d.color ? ' class="on"' : '') + ' aria-label="' + c + '"></button>').join('') + '</div></div>'
      + ta('pgBio', 'About you', d.bio, 'maxlength="1000" rows="4" placeholder="Your playing background, coaching style, achievements…"')
      + '<div class="pl-row2">' + f('pgYears', 'Years coaching', d.years, 'type="number" min="0" max="60" inputmode="numeric"') + f('pgLevels', 'Levels you teach', d.levels, 'maxlength="80" placeholder="Beginner to advanced"') + '</div>'
      + '<div class="pl-row2">' + f('pgCerts', 'Certifications (optional)', d.certs, 'maxlength="120" placeholder="e.g. PPR Certified, IPTPA Level 1"') + f('pgLang', 'Languages', d.languages, 'maxlength="60" placeholder="English, Filipino, Waray"') + '</div></section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Training mechanics &amp; conditions</h2></div>' + ta('pgMech', 'Shown on your page', d.mechanics, 'maxlength="2000" rows="7" placeholder="• Arrive 10 minutes early for warm-up\n• Bring your own paddle and water (paddles for rent ₱50)\n• Non-marking shoes only\n• Cancellations at least 12 hours before\n• Rain or court closure: we reschedule"') + '</section>'
      + '</div><div class="pl-ed-col">'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Contact</h2></div><div class="pl-row2">' + f('pgPhone', 'Contact number', d.phone, 'maxlength="30" inputmode="tel"') + f('pgEmail', 'Email', d.email, 'type="email" maxlength="80"') + '</div>' + f('pgFb', 'Facebook page (optional)', d.fb_url, 'type="url" maxlength="300" placeholder="https://facebook.com/…"') + '</section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Where you teach</h2></div><p class="bk-muted">Trainees see this court with a map and directions.</p><div class="pl-row2">' + f('pgVenue', 'Court / venue name', d.venue, 'maxlength="80" placeholder="e.g. YEPJO Courts"') + f('pgAddr', 'Address', d.address, 'maxlength="160"') + '</div>'
      + f('pgMap', 'Google Maps link (optional)', '', 'type="url" maxlength="400" placeholder="Paste a Google Maps link to pin the exact spot"') + '<div class="pl-pin"><span id="pgPin" class="bk-muted"></span><button type="button" class="bk-btn ghost sm" id="pgLoc">Use my location</button></div></section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>How trainees pay you</h2></div><p class="bk-muted">Payments go straight to you. DinkyKong takes no commission.</p>'
      + '<div class="pl-payq"><button type="button" class="pl-qr-up" id="pgQr">' + (d.pay_qr_url ? '<img src="' + esc(d.pay_qr_url) + '" alt="">' : IC.qr + '<small>Upload your GCash / InstaPay QR</small>') + '</button><div>' + f('pgPayName', 'Account name', d.pay_name, 'maxlength="60"') + f('pgPayNum', 'Account number', d.pay_number, 'maxlength="40" inputmode="tel"') + '</div></div>'
      + '<label class="pl-check"><input type="checkbox" id="pgCourt"' + (d.allow_court_pay ? ' checked' : '') + '><span>Also allow “pay at the court” — you approve each trainee</span></label></section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Link</h2></div><label class="bk-f"><span>Your page link</span><div class="pl-slug"><em>dinkykong.pro/coach/</em><input id="pgSlug" maxlength="40" value="' + esc(d.slug) + '"></div></label>'
      + '<label class="pl-check"><input type="checkbox" id="pgPub"' + (d.published ? ' checked' : '') + '><span>Page is public — trainees can book</span></label></section>'
      + '<div class="pl-ed-act"><button type="submit" class="bk-btn wide big" id="pgSave">Save changes</button><button type="button" class="bk-btn ghost wide sm danger" id="pgDel">Delete my coach page</button></div></div></form>';
    bindTabs();
    const pin = () => { $('pgPin').textContent = d.lat != null ? 'Pinned: ' + (+d.lat).toFixed(5) + ', ' + (+d.lng).toFixed(5) : 'No map pin — trainees get directions to the address.'; }; pin();
    $('pgColors').onclick = (e) => { const b = e.target.closest('[data-c]'); if (!b) return; d.color = b.dataset.c; setBrand(d.color); $('pgColors').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); };
    $('pgMap').oninput = () => { const c = parseCoords($('pgMap').value); if (c) { d.lat = c[0]; d.lng = c[1]; pin(); toast('Pin set from the link'); } };
    $('pgLoc').onclick = () => { if (!navigator.geolocation) return toast('This browser can’t share its location'); navigator.geolocation.getCurrentPosition((p) => { d.lat = p.coords.latitude; d.lng = p.coords.longitude; pin(); toast('Pinned to where you are'); }, () => toast('Location not allowed')); };
    $('pgSlug').oninput = (e) => { e.target.value = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''); };
    const up = async (kind, opts, done) => { try { const u = await PBMedia.pickAndUpload(sb, me.id, kind, opts); if (u) done(u); } catch (e) { toast('Couldn’t upload that image'); } };
    $('pgLogo').onclick = () => up('coach-logo', { max: 512, square: true }, (u) => { d.logo_url = u; $('pgLogo').innerHTML = '<img src="' + esc(u) + '" alt="">'; });
    $('pgQr').onclick = () => up('coach-qr', { max: 900 }, (u) => { d.pay_qr_url = u; $('pgQr').innerHTML = '<img src="' + esc(u) + '" alt="">'; });
    $('pgF').onsubmit = async (e) => {
      e.preventDefault();
      const v = (id) => $(id).value.trim() || null;
      const row = { name: $('pgName').value.trim(), tagline: v('pgTag'), color: d.color, bio: v('pgBio'), years: $('pgYears').value === '' ? null : +$('pgYears').value, levels: v('pgLevels'), certs: v('pgCerts'), languages: v('pgLang'), mechanics: v('pgMech'),
        phone: v('pgPhone'), email: v('pgEmail'), fb_url: v('pgFb'), venue: v('pgVenue'), address: v('pgAddr'), lat: d.lat, lng: d.lng, logo_url: d.logo_url, pay_qr_url: d.pay_qr_url, pay_name: v('pgPayName'), pay_number: v('pgPayNum'),
        allow_court_pay: $('pgCourt').checked, slug: $('pgSlug').value.trim(), published: $('pgPub').checked };
      if (row.name.length < 2) return toast('Add your coach name'); if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(row.slug)) return toast(ERR.slug_check);
      if (!row.pay_qr_url && !row.pay_number && !row.allow_court_pay) return toast('Add a payment QR or allow pay at the court');
      $('pgSave').disabled = true; const { data, error } = await sb.from('dk_coaches').update(row).eq('id', C.id).select().single(); $('pgSave').disabled = false;
      if (error) return toast(errMsg(error)); C = data; $('chLogo').src = C.logo_url || DKLOGO; toast('Saved'); viewPage();
    };
    $('pgDel').onclick = async () => { if (!confirm('Delete your coach page, classes, schedules and bookings? This can’t be undone.')) return; const { error } = await sb.from('dk_coaches').delete().eq('id', C.id); if (error) return toast(errMsg(error)); C = null; toast('Coach page deleted'); go(''); };
  }

  /* ---------- plan & verified badge ---------- */
  async function viewPlan() {
    $('chMain').innerHTML = head('plan', 'Plan & verified badge', '₱88 per month, flat. No commission on your classes.') + '<div class="bk-grid pl-grid"><div class="pl-colm" id="plL"></div><aside class="pl-aside" id="plR"></aside></div>';
    bindTabs();
    const { data: H } = await sb.from('dk_coach_passes').select('*').eq('coach_id', C.id).order('created_at', { ascending: false }).limit(20);
    const pend = (H || []).find((p) => p.status === 'pending');
    const trial = !C.paid_until || new Date(C.trial_until) >= new Date(C.paid_until), until = trial ? C.trial_until : C.paid_until, active = new Date(until) > new Date();
    let months = 1;
    $('plL').innerHTML = '<section class="bk-card"><div class="pl-plan-now"><span class="pl-plan-ic">' + IC.crown + '</span><div><small>Your plan</small><b>' + (active ? (trial ? 'Free trial' : 'Coach plan') + ' · until ' + dShort(until) : 'Expired ' + dShort(until)) + '</b><span>' + (active ? 'Your page is live and trainees can book.' : 'Your page is hidden until you renew.') + '</span></div></div></section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Renew</h2></div>' + (pend ? '<div class="pl-me pend"><b>Payment waiting for approval</b><span>' + pend.months + ' month' + (pend.months > 1 ? 's' : '') + ' · ' + peso(pend.amount) + ' · Ref ' + esc(pend.reference) + '</span><p>DinkyKong approves it shortly — your plan extends automatically.</p></div>'
        : '<div class="ch-months" id="plM">' + [1, 3, 6, 12].map((m) => '<button type="button" data-m="' + m + '"' + (m === 1 ? ' class="on"' : '') + '><b>' + m + ' month' + (m > 1 ? 's' : '') + '</b><span>' + peso(88 * m) + '</span></button>').join('') + '</div>'
        + '<div class="bk-qr"><img src="/icons/instapay-qr.png" alt="DinkyKong InstaPay QR"><div class="bk-qr-t"><small>Scan with GCash, Maya or any bank app</small><b id="plAmt">' + peso(88) + '</b><span>Pay exactly this amount to DinkyKong</span></div></div>'
        + '<form class="bk-form" id="plF">' + f('plRef', 'Reference number', '', 'maxlength="40" inputmode="numeric" placeholder="From your payment receipt" required') + '<button type="submit" class="bk-btn wide">Send payment for approval</button></form>') + '</section>'
      + ((H || []).length ? '<section class="bk-card"><div class="bk-card-h"><h2>History</h2></div>' + H.map((p) => '<div class="ch-hist"><span>' + dShort(p.created_at) + ' · ' + p.months + ' mo · ' + peso(p.amount) + '</span><i class="pl-pill ' + ({ approved: 'ok', pending: 'pend', rejected: 'bad' })[p.status] + '">' + p.status + '</i></div>').join('') + '</section>' : '');
    const req = C.verify_requested_at && !C.verified;
    $('plR').innerHTML = '<section class="bk-card"><div class="bk-card-h"><h2>Verified coach badge</h2></div>' + (C.verified ? '<div class="pl-me ok"><b>' + VB + ' You’re a verified coach</b><span>The badge shows on your page and in search.</span></div>'
      : '<p class="bk-muted">Anyone can coach on DinkyKong. Known coaches get the blue badge — send simple proof: your Facebook page, a portfolio, or photos of past sessions.</p>'
        + (req ? '<div class="pl-me pend"><b>Request sent ' + dShort(C.verify_requested_at) + '</b><span>DinkyKong is reviewing it.</span></div>' : '')
        + '<form class="bk-form" id="vfF">' + ta('vfNote', 'Links or details', C.verify_note || C.fb_url || '', 'maxlength="600" rows="3" placeholder="Facebook page, portfolio link, clubs you coach for…"')
        + '<div class="bk-f"><span>Photos of your sessions (up to 6)</span><div class="ch-proofs" id="vfImgs"></div><button type="button" class="bk-btn ghost sm" id="vfAdd">' + IC.img + 'Add photo</button></div>'
        + '<button type="submit" class="bk-btn wide">' + (req ? 'Update request' : 'Request verified badge') + '</button></form>') + '</section>';
    const mb = $('plM'); if (mb) mb.onclick = (e) => { const b = e.target.closest('[data-m]'); if (!b) return; months = +b.dataset.m; mb.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); $('plAmt').textContent = peso(88 * months); };
    const pf = $('plF'); if (pf) pf.onsubmit = async (e) => { e.preventDefault(); const r = $('plRef').value.trim(); if (!r) return toast(ERR.NEED_REF); const { error } = await sb.rpc('dk_coach_pass_buy', { p_months: months, p_ref: r }); if (error) return toast(errMsg(error)); toast('Payment sent — DinkyKong will approve it shortly'); viewPlan(); };
    if (!C.verified) {
      const imgs = (C.verify_images || []).slice();
      const paintImgs = () => { $('vfImgs').innerHTML = imgs.map((u, i) => '<span><img src="' + esc(u) + '" alt=""><button type="button" data-i="' + i + '" aria-label="Remove">✕</button></span>').join(''); $('vfAdd').disabled = imgs.length >= 6; };
      paintImgs();
      $('vfImgs').onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) { imgs.splice(+b.dataset.i, 1); paintImgs(); } };
      $('vfAdd').onclick = async () => { try { const u = await PBMedia.pickAndUpload(sb, me.id, 'coach-proof', { max: 1400 }); if (u) { imgs.push(u); paintImgs(); } } catch (e) { toast('Couldn’t upload that photo'); } };
      $('vfF').onsubmit = async (e) => { e.preventDefault(); const { error } = await sb.rpc('dk_coach_verify_request', { p_note: $('vfNote').value.trim(), p_images: imgs }); if (error) return toast(errMsg(error)); await loadMember(); toast('Request sent — DinkyKong will review it'); viewPlan(); };
    }
  }

  /* ---------- reviews ---------- */
  async function viewReviews() {
    $('chMain').innerHTML = head('reviews', 'Reviews', 'What your trainees say. Reply to thank them or answer a concern.') + '<section class="bk-card" id="rvList"><div class="bk-loading"><span></span></div></section>';
    bindTabs();
    const { data } = await sb.from('dk_coach_reviews').select('*').eq('coach_id', C.id).order('created_at', { ascending: false }).limit(200);
    const R = data || [], avg = R.length ? (R.reduce((a, r) => a + r.stars, 0) / R.length).toFixed(1) : null;
    $('rvList').innerHTML = '<div class="bk-card-h"><h2>' + (avg ? stars(avg) + ' ' + avg + ' · ' + R.length + ' review' + (R.length > 1 ? 's' : '') : 'No reviews yet') + '</h2></div>'
      + (R.length ? R.map((r) => '<div class="ch-rev" data-id="' + r.id + '"><div>' + stars(r.stars) + '<b>' + esc(r.name || 'Trainee') + '</b><small>' + dShort(r.created_at) + '</small></div>' + (r.body ? '<p>' + esc(r.body) + '</p>' : '')
        + (r.reply ? '<p class="ch-reply"><b>You:</b> ' + esc(r.reply) + '</p>' : '') + '<button type="button" class="bk-link" data-reply>' + (r.reply ? 'Edit reply' : 'Reply') + '</button></div>').join('') : '<p class="bk-muted">Trainees can rate you after a class. Mark classes as done so they can review.</p>');
    $('rvList').onclick = async (e) => { const b = e.target.closest('[data-reply]'); if (!b) return; const id = b.closest('[data-id]').dataset.id, r = R.find((x) => x.id === id); const t = prompt('Your reply', r.reply || ''); if (t === null) return;
      const { error } = await sb.from('dk_coach_reviews').update({ reply: t.trim() || null }).eq('id', id); if (error) return toast(errMsg(error)); toast('Reply saved'); viewReviews(); };
  }
})();
