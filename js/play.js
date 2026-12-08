/* DinkyKong Open Play — online sessions.
 *  /play/<slug>        public invitation: details, players, register (account or guest), pay the organizer (QR or at the venue), check in
 *  /play/              organizer: my sessions, create / edit, registrations (approve, paid, check in, walk-ins), plan (free / trial / passes / vouchers)
 *  /play/?e=<id>       organizer: one session          /play/?edit=<id> | ?new=1  editor          /play/?tab=plan  plan & billing
 * Running the games themselves happens in openplay.html?event=<id>, which pulls in the checked-in players. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const peso = (n) => '₱' + Number(n || 0).toLocaleString('en-PH', { maximumFractionDigits: 2 });
  const TZ = 'Asia/Manila';
  const when = (d, o) => new Date(d).toLocaleString('en-PH', Object.assign({ timeZone: TZ }, o));
  const dLong = (d) => when(d, { weekday: 'long', month: 'long', day: 'numeric' });
  const dShort = (d) => when(d, { weekday: 'short', month: 'short', day: 'numeric' });
  const tm = (d) => when(d, { hour: 'numeric', minute: '2-digit' });
  const manilaParts = (d) => { const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(d)); const g = (t) => p.find((x) => x.type === t).value; return { day: g('year') + '-' + g('month') + '-' + g('day'), time: (g('hour') === '24' ? '00' : g('hour')) + ':' + g('minute') }; };
  const fromManila = (day, time) => new Date(day + 'T' + (time || '00:00') + ':00+08:00').toISOString();
  function toast(t) { const e = $('plToast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 3200); }
  const ERR = {
    NEED_PHONE: 'Add your mobile number', NEED_NAME: 'Add your name', NEED_REF: 'Type the reference number of your payment', EVENT_CLOSED: 'Registration is closed', EVENT_OVER: 'This session is over',
    NO_VENUE_PAY: 'This organizer asks for payment by QR', NO_QR: 'The organizer hasn’t added a payment QR yet', FULL: 'This session is full', RATE_LIMIT: 'Too many tries — wait a little',
    BAD_CODE: 'That check-in code doesn’t match', NOT_REGISTERED: 'You’re not registered for this session', NOT_CONFIRMED: 'Your slot isn’t confirmed yet — ask the organizer',
    NEED_PROFILE: 'Create your DinkyKong profile first', TRIAL_USED: 'Your free trial was already used', PENDING_EXISTS: 'You already have a payment waiting for approval',
    BAD_VOUCHER: 'That voucher code isn’t valid', VOUCHER_USED: 'That voucher was already used', PLAN_COURTS: 'Your plan doesn’t cover that many courts', PLAN_PLAYERS: 'The free plan allows up to 16 players',
    BAD_IMAGE: 'Upload the image again', dk_op_events_slug_key: 'That link is taken — try another', slug_check: 'Link: letters, numbers and dashes only', NOT_ALLOWED: 'Not allowed'
  };
  const errMsg = (e) => { const m = String((e && e.message) || e || ''); const k = Object.keys(ERR).find((x) => m.includes(x)); return k ? ERR[k] : 'Something went wrong — check the internet connection'; };
  const svg = (d) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  const IC = {
    cal: svg('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),
    clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    pin: svg('<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'),
    users: svg('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>'),
    court: svg('<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M12 4v16M3 12h18"/>'),
    tag: svg('<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>'),
    star: svg('<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>'),
    phone: svg('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>'),
    fb: svg('<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>'),
    link: svg('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>'),
    nav: svg('<path d="m3 11 19-9-9 19-2-8-8-2z"/>'),
    check: svg('<path d="M20 6 9 17l-5-5"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    edit: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
    share: svg('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>'),
    play: svg('<path d="m6 4 14 8-14 8z"/>'),
    qr: svg('<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>'),
    dl: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>'),
    img: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="m21 17-5-5-8 7"/>'),
    crown: svg('<path d="m2 18 2-11 5 5 3-7 3 7 5-5 2 11z"/><path d="M4 21h16"/>'),
    left: svg('<path d="m15 18-6-6 6-6"/>'),
    x: svg('<path d="M18 6 6 18M6 6l12 12"/>')
  };
  const DKLOGO = '/icons/dk-badge.webp';
  const COLORS = ['#39ff14', '#22d3ee', '#3b82f6', '#a855f7', '#ec4899', '#f97316', '#facc15', '#10b981', '#ef4444'];
  const SKILLS = ['All levels', 'Beginner', 'Beginner – Intermediate', 'Intermediate', 'Intermediate – Advanced', 'Advanced', '3.0 and up', '3.5 and up', '4.0 and up'];

  const P = new URLSearchParams(location.search);
  const slug = (location.pathname.match(/\/play\/([a-z0-9-]+)/) || [])[1] || P.get('s') || '';
  let sb = null, me = null, member = null, plan = null;
  const modal = $('plModal'), sheet = $('plSheet');
  function closeModal() { modal.classList.add('hidden'); sheet.dataset.step = ''; }
  modal.addEventListener('click', (e) => { if (e.target === modal || e.target.closest('[data-close]')) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.classList.contains('hidden')) closeModal(); });
  function openSheet(step, html) { modal.classList.remove('hidden'); sheet.dataset.step = step; sheet.innerHTML = html; }
  const sheetHead = (t) => '<div class="bk-sh-h"><h3>' + t + '</h3><button type="button" class="bk-x" data-close aria-label="Close">✕</button></div>';
  const setBrand = (c) => document.documentElement.style.setProperty('--brand', c || '#39ff14');
  const go = (q) => { history.pushState(null, '', '/play/' + (q ? '?' + q : '')); route(); };
  window.addEventListener('popstate', () => route());
  const tokens = () => { try { return JSON.parse(localStorage.getItem('dk.op.tokens') || '[]'); } catch (e) { return []; } };
  const addToken = (t) => { try { const a = tokens().filter((x) => x !== t); a.unshift(t); localStorage.setItem('dk.op.tokens', JSON.stringify(a.slice(0, 40))); } catch (e) {} };
  const qrLib = () => PBCommon.loadScript(PBCommon.LIBS.qr);
  const qrSvg = (text) => { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); };
  // members show their profile photo; everyone else the DK avatar they picked (or one given by name)
  const dkAv = (p) => '/icons/av/av' + ((p && p.av >= 1 && p.av <= 15) ? p.av : ((String((p && p.name) || '').length % 15) + 1)) + '.webp';
  const avatar = (p) => '<img src="' + esc(p && p.avatar_url ? p.avatar_url : dkAv(p)) + '" alt="" referrerpolicy="no-referrer">';

  /* ---------- boot ---------- */
  (async () => {
    try { await PBAuth.init(); } catch (e) { $('plMain').innerHTML = '<div class="bk-empty">This page needs an internet connection.</div>'; return; }
    sb = PBAuth.client; me = PBAuth.user;
    await loadMember(); paintMe();
    PBAuth.onChange(async () => { const was = me && me.id; me = PBAuth.user; if ((me && me.id) !== was) { await loadMember(); paintMe(); route(); } });
    route();
  })();
  async function loadMember() {
    member = null; plan = null;
    if (!me) return;
    const { data } = await sb.from('dk_members').select('id,name,handle,avatar_url').eq('id', me.id).maybeSingle();
    member = data || null;
  }
  function paintMe() {
    const b = $('plMe');
    if (me) { const n = (member && member.name) || (PBAuth.profile && PBAuth.profile.full_name) || me.email || 'You'; b.textContent = n.split(' ')[0].split('@')[0]; b.title = 'Signed in as ' + (me.email || ''); b.onclick = () => go(''); }
    else { b.textContent = 'Sign in'; b.onclick = () => PBAuth.signIn(location.pathname + location.search); }
  }
  function route() {
    clearInterval(route.poll); if (route.ch) { try { sb.removeChannel(route.ch); } catch (e) {} route.ch = null; }
    const p = new URLSearchParams(location.search);
    if (slug) return viewPublic();
    setBrand('#39ff14'); $('plLogo').src = DKLOGO; $('plTitle').textContent = 'Open Play'; document.title = 'Open Play · DinkyKong';
    if (!me) return signInWall();
    if (!member) return profileWall();
    hasLog();
    if (p.get('tab') === 'plan') return viewPlan();
    if (p.get('tab') === 'log') return viewLog();
    if (p.get('new')) return viewEditor(null);
    if (p.get('edit')) return viewEditor(p.get('edit'));
    if (p.get('e')) return viewManage(p.get('e'));
    return viewHome();
  }

  /* ---------- sign in / profile ---------- */
  function signInWall() {
    $('plMain').innerHTML = '<section class="pl-wall"><div class="pl-wall-ic">' + IC.users + '</div><h1>Run your open play on DinkyKong</h1>'
      + '<p>Create a session page with your club’s logo, take registrations and payments to your own QR, check players in, and run the courts with fair queuing.</p>'
      + '<ul class="pl-feat"><li>' + IC.check + 'Personalized invitation & shareable link</li><li>' + IC.check + 'Pay by QR or at the venue — you approve</li><li>' + IC.check + 'Waitlist and QR check-in</li><li>' + IC.check + 'Free for 2 courts · 7-day free trial for more</li></ul>'
      + '<div id="plGis"></div><button class="bk-btn" id="plSignIn" type="button">Continue with Google</button></section>';
    PBAuth.mountGoogleButton($('plGis')).then((ok) => { if (ok) $('plSignIn').classList.add('hidden'); });
    $('plSignIn').onclick = () => PBAuth.signIn(location.pathname + location.search);
  }
  function profileWall(next) {
    const nm = (PBAuth.profile && PBAuth.profile.full_name) || (me.email || '').split('@')[0];
    const html = '<form class="bk-form" id="plPf"><p class="bk-muted">Open play uses your free DinkyKong player profile. Your name and photo are public on dinkykong.pro.</p>'
      + '<label class="bk-f"><span>Your name</span><input id="plPfName" maxlength="40" required value="' + esc(nm) + '"></label>'
      + '<button type="submit" class="bk-btn wide" id="plPfGo">Create profile & continue</button></form>';
    if (next) openSheet('profile', sheetHead('Create your DinkyKong profile') + html);
    else $('plMain').innerHTML = '<section class="pl-wall"><h1>Create your DinkyKong profile</h1>' + html + '</section>';
    $('plPf').onsubmit = async (e) => {
      e.preventDefault(); const name = $('plPfName').value.trim(); if (!name) return;
      $('plPfGo').disabled = true;
      const base = (name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'player').slice(0, 14);
      let r = null;
      for (let i = 0; i < 3; i++) {
        r = await sb.from('dk_members').insert({ id: me.id, name, handle: base + '_' + Math.floor(1000 + Math.random() * 9000), avatar_url: (() => { try { return (JSON.parse(localStorage.getItem('dk.op.guest')) || {}).pic || null; } catch (e) { return null; } })() || (PBAuth.profile && PBAuth.profile.avatar_url) || null }).select('id,name,handle,avatar_url').single();
        if (!r.error || !/handle/.test(r.error.message)) break;
      }
      if (r.error) { $('plPfGo').disabled = false; return toast(errMsg(r.error)); }
      member = r.data; paintMe(); toast('Welcome to DinkyKong!');
      if (next) { closeModal(); next(); } else route();
    };
  }
  async function getPlan() { const { data } = await sb.rpc('dk_op_plan'); plan = data || { tier: 'free', courts: 2, players: 16, branding: false }; return plan; }
  const tierLabel = (p) => p.tier === 'owner' ? 'DinkyKong owner · unlimited' : p.tier === 'trial' ? 'Free trial' + (p.until ? ' · until ' + dShort(p.until) : '') : p.tier === 'paid' ? (p.courts ? p.courts + ' court' + (p.courts > 1 ? 's' : '') : 'Unlimited courts') + (p.until ? ' · until ' + dShort(p.until) : ' · no end date') : 'Free · up to 2 courts, 16 players';

  /* =====================================================================
   *  PUBLIC INVITATION  /play/<slug>
   * ===================================================================== */
  let D = null;
  async function loadPublic() {
    const { data, error } = await sb.rpc('dk_op_event_public', { p_slug: slug, p_tokens: tokens() });
    if (error) throw error;
    return data;
  }
  async function viewPublic() {
    try { D = await loadPublic(); } catch (e) { $('plMain').innerHTML = '<div class="bk-empty"><b>Couldn’t load this session</b><p>Check the internet connection and try again.</p></div>'; return; }
    if (!D) { $('plMain').innerHTML = '<div class="bk-empty"><b>Session not found</b><p>The link may be wrong, or the organizer removed it.</p><a class="bk-btn" href="/">Go to DinkyKong</a></div>'; return; }
    const E = D.event, br = E.branded;
    setBrand(br && E.color ? E.color : '#39ff14');
    $('plLogo').src = br && E.logo_url ? E.logo_url : DKLOGO; $('plTitle').textContent = (br && E.club) || 'Open Play';
    $('plBrand').href = location.pathname;
    document.title = E.title + ' · Open Play';
    paintPublic();
    route.poll = setInterval(async () => { if (document.hidden || !modal.classList.contains('hidden')) return; try { const d = await loadPublic(); if (d) { D = d; paintPublic(); } } catch (e) {} }, 25000);
    const code = P.get('checkin'); if (code) setTimeout(() => checkIn(code), 400);
    loadLive(); setInterval(() => { if (!LB) loadLive(); }, 60000);
  }
  function eventState(E) {
    const end = new Date(E.ends_at || new Date(E.starts_at).getTime() + 6 * 3600e3);
    if (E.status === 'cancelled') return ['bad', 'Cancelled'];
    if (end < new Date()) return ['off', 'Finished'];
    if (new Date(E.starts_at) <= new Date()) return ['live', 'Happening now'];
    if (E.status === 'closed') return ['off', 'Registration closed'];
    return ['ok', 'Registration open'];
  }
  function paintPublic() {
    const E = D.event, br = E.branded, st = eventState(E), left = Math.max(0, E.max_players - D.taken);
    const club = br && E.club ? E.club : null;
    const pct = Math.min(100, Math.round(D.taken / E.max_players * 100));
    const mine = (D.mine || [])[0];
    const dir = E.lat != null ? 'https://www.google.com/maps/dir/?api=1&destination=' + E.lat + ',' + E.lng : E.address ? 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent((E.venue ? E.venue + ', ' : '') + E.address) : '';
    const mapQ = E.lat != null ? E.lat + ',' + E.lng : E.address ? (E.venue ? E.venue + ', ' : '') + E.address : '';
    const facts = [
      [IC.cal, dLong(E.starts_at)],
      [IC.clock, tm(E.starts_at) + (E.ends_at ? ' – ' + tm(E.ends_at) : '')],
      E.venue || E.address ? [IC.pin, esc(E.venue || '') + (E.venue && E.address ? ' · ' : '') + esc(E.address || '')] : null,
      [IC.court, E.courts + ' court' + (E.courts > 1 ? 's' : '')],
      [IC.star, esc(E.skill || 'All levels')],
      [IC.tag, Number(E.fee) > 0 ? peso(E.fee) + ' per player' : 'Free']
    ].filter(Boolean);
    $('plMain').innerHTML = '<section class="pl-hero' + (br ? ' br' : '') + '"><div class="pl-hero-bg"></div><div class="pl-hero-in">'
      + '<div class="pl-host">' + (br && E.logo_url ? '<img class="pl-host-logo" src="' + esc(E.logo_url) + '" alt="">' : '<span class="pl-host-av">' + avatar(D.organizer) + '</span>')
      + '<div><small>' + (club ? 'Hosted by' : 'Organized by') + '</small><b>' + esc(club || D.organizer.name) + '</b></div></div>'
      + '<span class="pl-state ' + st[0] + '">' + st[1] + '</span>'
      + '<h1>' + esc(E.title) + '</h1>'
      + '<div class="pl-when"><span>' + IC.cal + dShort(E.starts_at) + '</span><span>' + IC.clock + tm(E.starts_at) + (E.ends_at ? ' – ' + tm(E.ends_at) : '') + '</span>' + (E.venue ? '<span>' + IC.pin + esc(E.venue) + '</span>' : '') + '</div>'
      + '</div></section>'
      + '<div class="bk-grid pl-grid"><div class="pl-colm">'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Session details</h2></div><ul class="pl-facts">' + facts.map((f) => '<li>' + f[0] + '<span>' + f[1] + '</span></li>').join('') + '</ul>'
      + (E.notes ? '<p class="pl-notes">' + esc(E.notes) + '</p>' : '') + '</section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Players</h2><small>' + D.taken + ' / ' + E.max_players + (D.waitlist ? ' · ' + D.waitlist + ' on waitlist' : '') + '</small></div>'
      + (D.players.length ? '<div class="pl-players">' + D.players.map((p) => '<span class="pl-pl"><span class="pl-av">' + avatar(p) + '</span><b>' + esc(p.name) + '</b></span>').join('') + '</div>' : '<p class="bk-muted">No confirmed players yet — be the first!</p>') + '</section>'
      + (mapQ ? '<section class="bk-card"><div class="bk-card-h"><h2>Location</h2></div><div class="bk-map"><iframe title="Map" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://maps.google.com/maps?q=' + encodeURIComponent(mapQ) + '&z=16&output=embed"></iframe></div>'
        + (E.address ? '<p class="bk-loc-a">' + IC.pin + '<span>' + esc(E.address) + '</span></p>' : '') + '<a class="bk-btn wide" href="' + esc(dir) + '" target="_blank" rel="noopener">' + IC.nav + 'Get directions</a></section>' : '')
      + '</div><aside class="bk-side pl-aside">'
      + '<section class="bk-card pl-reg"><div class="pl-fee"><b>' + (Number(E.fee) > 0 ? peso(E.fee) : 'Free') + '</b><span>' + (Number(E.fee) > 0 ? 'per player' : 'open play') + '</span></div>'
      + '<div class="pl-cap"><div class="pl-bar"><i style="width:' + pct + '%"></i></div><span>' + (left ? '<b>' + left + '</b> slot' + (left > 1 ? 's' : '') + ' left' : '<b>Full</b> · join the waitlist') + '</span></div>'
      + '<div id="plMine">' + mineHtml(mine, st) + '</div></section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Organizer</h2></div><div class="pl-org"><span class="pl-av lg">' + avatar(D.organizer) + '</span><div><b>' + esc(D.organizer.name) + '</b><small>@' + esc(D.organizer.handle) + '</small></div></div>'
      + '<div class="pl-links">' + (E.contact ? '<a class="bk-act" href="tel:' + esc(E.contact.replace(/[^0-9+]/g, '')) + '">' + IC.phone + '<span>' + esc(E.contact) + '</span></a>' : '')
      + (E.fb_url ? '<a class="bk-act" href="' + esc(E.fb_url) + '" target="_blank" rel="noopener">' + IC.fb + '<span>Facebook</span></a>' : '')
      + (E.reclub_url ? '<a class="bk-act" href="' + esc(E.reclub_url) + '" target="_blank" rel="noopener">' + IC.link + '<span>Reclub</span></a>' : '')
      + '<button type="button" class="bk-act" id="plShare">' + IC.share + '<span>Share</span></button></div></section>'
      + '</aside></div>';
    const b = $('plReg'); if (b) b.onclick = () => openRegister();
    const c = $('plCancel'); if (c) c.onclick = () => cancelReg(mine);
    const ci = $('plCheck'); if (ci) ci.onclick = () => askCode();
    $('plShare').onclick = () => shareLink(location.origin + '/play/' + E.slug, E.title);
    paintLive();
  }

  /* ---------- live courts: follow the organizer's board, tell me when I'm up ---------- */
  let LB = null, lbCh = null, lastKey = '';
  async function loadLive() {
    if (!D) return;
    const { data } = await sb.from('dk_op_boards').select('id,state,updated_at').eq('event_id', D.event.id).order('updated_at', { ascending: false }).limit(1).maybeSingle();
    if (!data || !data.state || Date.now() - new Date(data.updated_at).getTime() > 12 * 3600e3) return;
    LB = data; paintLive();
    if (!lbCh) lbCh = sb.channel('lb-' + data.id).on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'dk_op_boards', filter: 'id=eq.' + data.id }, (p) => { if (p.new && p.new.state) { LB.state = p.new.state; paintLive(); } }).subscribe();
  }
  function myStatus(st) {
    const r = (D.mine || [])[0];
    const isMe = (p) => p && ((r && p.r === r.id) || (me && p.m === me.id));
    if (!r && !me) return null;
    for (let k = 0; k < (st.courts || []).length; k++) { const c = st.courts[k]; if (c && c.a.concat(c.b).some(isMe)) return { key: 'c' + k + ':' + c.no, t: 'court', k, c }; }
    for (let i = 0; i < (st.next || []).length; i++) { const g = st.next[i]; if (g.a.concat(g.b).some(isMe)) return { key: 'n' + i, t: 'next', i, g }; }
    const pos = (st.line || []).findIndex(isMe); if (pos >= 0) return { key: 'l', t: 'line', pos, p: st.line[pos] };
    if ((st.rest || []).some(isMe)) return { key: 'r', t: 'rest' };
    return null;
  }
  function alertMe(title, body) {
    try { navigator.vibrate && navigator.vibrate([300, 150, 300, 150, 500]); } catch (e) {}
    try { const A = window.AudioContext || window.webkitAudioContext; if (A) { const a = alertMe.ctx || (alertMe.ctx = new A()), t = a.currentTime; [660, 880, 1100].forEach((f, i) => { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + i * .16); g.gain.exponentialRampToValueAtTime(0.3, t + i * .16 + .02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * .16 + .45); o.connect(g).connect(a.destination); o.start(t + i * .16); o.stop(t + i * .16 + .5); }); } } catch (e) {}
    try { if ('Notification' in window && Notification.permission === 'granted') { const o = { body, icon: '/icons/icon-192.png', tag: 'op-up', renotify: true, vibrate: [300, 150, 300] }; if (navigator.serviceWorker && navigator.serviceWorker.ready) navigator.serviceWorker.ready.then((r) => r.showNotification(title, o)).catch(() => new Notification(title, o)); else new Notification(title, o); } } catch (e) {}
  }
  function paintLive() {
    if (!LB || !D) return;
    const st = LB.state, aside = document.querySelector('.pl-aside'); if (!aside) return;
    let box = $('plLive'); if (!box) { box = document.createElement('section'); box.id = 'plLive'; box.className = 'bk-card pl-live'; aside.prepend(box); }
    const ms = myStatus(st), names = (side) => side.map((p) => esc(String(p.n || '').toLowerCase().replace(/(^|[\s-])\S/g, (x) => x.toUpperCase()))).join(' & '), fc = (side) => '<i class="pl-fs">' + side.map((p) => p.a ? '<img src="' + esc(p.a) + '" alt="">' : '').join('') + '</i>';
    let me2 = '';
    if (ms && ms.t === 'court') me2 = '<div class="pl-up go"><small>YOU’RE UP!</small><b>Court ' + (ms.k + 1) + '</b><span>' + fc(ms.c.a) + names(ms.c.a) + ' <em>vs</em> ' + fc(ms.c.b) + names(ms.c.b) + '</span></div>';
    else if (ms && ms.t === 'next') me2 = '<div class="pl-up soon"><small>' + (ms.i === 0 ? 'GET READY — YOU’RE NEXT' : 'COMING UP · GAME ' + (ms.i + 1)) + '</small><span>' + names(ms.g.a) + ' <em>vs</em> ' + names(ms.g.b) + '</span></div>';
    else if (ms && ms.t === 'line') me2 = '<div class="pl-up wait"><small>IN LINE</small><b>#' + (ms.pos + 1) + '</b><span>' + (ms.p.g || 0) + ' game' + (ms.p.g === 1 ? '' : 's') + ' played' + (ms.p.s ? ' · waiting ' + Math.max(0, Math.round((Date.now() - ms.p.s) / 60000)) + ' min' : '') + '</span></div>';
    else if (ms && ms.t === 'rest') me2 = '<div class="pl-up wait"><small>SITTING OUT</small><span>Tell the organizer when you’re ready to play again.</span></div>';
    const can = 'Notification' in window && Notification.permission === 'default';
    box.innerHTML = '<div class="bk-card-h"><h2><i class="pl-dot"></i>Live courts</h2><a href="/board.html?c=' + esc(LB.id) + '" target="_blank" rel="noopener">Court board ›</a></div>' + me2
      + (st.courts || []).map((c, k) => '<div class="pl-lc' + (c ? ' on' : '') + '"><b>' + (k + 1) + '</b>' + (c ? '<div class="pl-lt"><span>' + fc(c.a) + '<i>' + names(c.a) + '</i></span><em>vs</em><span>' + fc(c.b) + '<i>' + names(c.b) + '</i></span></div>' : '<span class="free">Open — next game soon</span>') + '</div>').join('')
      + (ms && can ? '<button type="button" class="bk-btn ghost wide sm" id="plNotif">🔔 Alert me when I’m up</button>' : '');
    const nb = $('plNotif'); if (nb) nb.onclick = () => Notification.requestPermission().then(() => paintLive());
    const key = ms ? ms.key : '';
    if (key && key !== lastKey && lastKey !== '') {
      if (ms.t === 'court') alertMe('You’re up on Court ' + (ms.k + 1) + '!', names(ms.c.a).replace(/&amp;/g, '&') + ' vs ' + names(ms.c.b).replace(/&amp;/g, '&'));
      else if (ms.t === 'next' && ms.i === 0) alertMe('Get ready — you’re next', 'Head to the courts.');
    }
    lastKey = key || '-';
  }
  function mineHtml(r, st) {
    const E = D.event;
    const closed = st[0] === 'bad' || st[0] === 'off';
    if (!r) return closed ? '<p class="bk-muted pl-c">' + st[1] + '.</p>' : '<button type="button" class="bk-btn wide big" id="plReg">' + (D.taken >= E.max_players ? 'Join the waitlist' : 'Register') + '</button><p class="bk-fine">' + (Number(E.fee) > 0 ? (E.allow_venue_pay ? 'Pay by QR now, or at the venue' : 'Pay the organizer by QR') + ' · the organizer confirms your slot' : 'Free — your slot is confirmed right away') + '</p>';
    const S = {
      pending: ['pend', 'Waiting for the organizer', r.method === 'venue' ? 'Pay ' + peso(E.fee) + ' at the venue. The organizer will confirm your slot.' : 'The organizer is checking your payment.'],
      confirmed: ['ok', r.checked_in_at ? 'Checked in · you’re in the queue' : 'You’re in!', r.checked_in_at ? 'Checked in at ' + tm(r.checked_in_at) + '. Watch the court board for your name.' : 'See you on ' + dShort(E.starts_at) + ', ' + tm(E.starts_at) + '. Scan the check-in QR at the venue when you arrive.'],
      waitlist: ['wait', 'On the waitlist · #' + (r.pos || 1), 'You move up automatically when a slot opens.'],
      rejected: ['bad', 'Not accepted', 'Contact the organizer if you think this is a mistake.']
    }[r.status] || ['pend', r.status, ''];
    return '<div class="pl-me ' + S[0] + '"><b>' + esc(S[1]) + '</b><span>' + esc(r.name) + (r.paid ? ' · paid' : r.method === 'venue' ? ' · pay at venue' : r.method === 'qr' ? ' · QR payment' : '') + '</span><p>' + esc(S[2]) + '</p></div>'
      + (r.status === 'confirmed' && !r.checked_in_at && !closed ? '<button type="button" class="bk-btn wide" id="plCheck">' + IC.qr + 'I’m at the venue — check in</button>' : '')
      + (['pending', 'confirmed', 'waitlist'].includes(r.status) && !r.checked_in_at && !closed ? '<button type="button" class="bk-btn ghost wide sm" id="plCancel">Cancel my registration</button>' : '');
  }
  async function refreshPublic() { try { const d = await loadPublic(); if (d) { D = d; paintPublic(); } } catch (e) {} }

  function openRegister() {
    const E = D.event, fee = Number(E.fee) > 0, full = D.taken >= E.max_players;
    const hasQr = !!(E.pay_qr_url || E.pay_number);
    let method = fee ? (hasQr ? 'qr' : 'venue') : 'free';
    const nm = (member && member.name) || '';
    let pickAv = 0, pic = null; try { const g0 = JSON.parse(localStorage.getItem('dk.op.guest')) || {}; pickAv = +g0.av || 0; pic = g0.pic || null; } catch (e) {}
    openSheet('reg', sheetHead(full ? 'Join the waitlist' : 'Register') + '<form class="bk-form" id="plRf">'
      + '<div class="bk-sh-sum"><div><b>' + esc(E.title) + '</b><span>' + dShort(E.starts_at) + ' · ' + tm(E.starts_at) + '</span></div><strong>' + (fee ? peso(E.fee) : 'Free') + '</strong></div>'
      + (me ? '' : '<p class="pl-signin-hint">Have a DinkyKong account? <button type="button" class="bk-link" id="plRfSign">Sign in</button> to keep your games and ratings. Or register as a guest:</p>')
      + '<label class="bk-f"><span>Name</span><input id="rfName" maxlength="40" required value="' + esc(nm) + '" autocomplete="name"></label>'
      + (me ? '' : '<div class="bk-f"><span>Upload your photo or pick an avatar</span><div class="pl-avp" id="rfAv"><button type="button" data-av="pic" class="pl-pic' + (pic ? ' has' + (!pickAv ? ' on' : '') : '') + '" aria-label="Upload my photo">' + (pic ? '<img src="' + esc(pic) + '" alt="">' : '') + '<span>📷<b>' + (pic ? 'Change' : 'Photo') + '</b></span></button>' + Array.from({ length: 15 }, (_, i) => i + 1).map((n) => '<button type="button" data-av="' + n + '"' + (n === pickAv ? ' class="on"' : '') + ' aria-label="Avatar ' + n + '"><img src="/icons/av/av' + n + '.webp" alt=""></button>').join('') + '</div></div>')
      + (me ? '' : '<label class="bk-f"><span>Mobile number</span><input id="rfPhone" maxlength="30" required inputmode="tel" autocomplete="tel" placeholder="09XX XXX XXXX"></label>')
      + (fee && !full ? '<fieldset class="bk-pay"><legend>Payment</legend>'
        + (hasQr ? '<label class="bk-po"><input type="radio" name="rfPay" value="qr"' + (method === 'qr' ? ' checked' : '') + '><span><b>Pay now by QR</b><small>GCash, Maya or any bank app — then type the reference</small></span></label>' : '')
        + (E.allow_venue_pay ? '<label class="bk-po"><input type="radio" name="rfPay" value="venue"' + (method === 'venue' ? ' checked' : '') + '><span><b>Pay at the venue</b><small>The organizer approves your slot</small></span></label>' : '')
        + '</fieldset><div id="rfQr" class="' + (method === 'qr' ? '' : 'hidden') + '"><div class="bk-qr">' + (E.pay_qr_url ? '<img src="' + esc(E.pay_qr_url) + '" alt="Organizer payment QR">' : '<div></div>')
        + '<div class="bk-qr-t"><small>' + esc(E.pay_name || 'Organizer') + (E.pay_number ? ' · ' + esc(E.pay_number) : '') + '</small><b>' + peso(E.fee) + '</b><span>Pay exactly this amount</span></div>'
        + '<label class="bk-f"><span>Reference number</span><input id="rfRef" maxlength="40" inputmode="numeric" placeholder="From your payment receipt"></label></div></div>' : '')
      + (fee && full ? '<p class="bk-muted">You’ll pay when a slot opens and you move up.</p>' : '')
      + '<button type="submit" class="bk-btn wide" id="rfGo">' + (full ? 'Join waitlist' : fee ? 'Register' : 'Register — it’s free') + '</button>'
      + '<p class="bk-fine">Your name shows on the players list. Your number is shared only with the organizer.</p></form>');
    if (!me) $('plRfSign').onclick = () => PBAuth.signIn(location.pathname + location.search);
    const saveG = (o) => { try { localStorage.setItem('dk.op.guest', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('dk.op.guest') || '{}'), o))); } catch (e) {} };
    if (!me) $('rfAv').onclick = async (e) => {
      const t = e.target.closest('button[data-av]'); if (!t) return;
      const sel = () => $('rfAv').querySelectorAll('button').forEach((y) => y.classList.toggle('on', y === t));
      if (t.dataset.av === 'pic') {
        if (pic && !t.classList.contains('on') && !e.target.closest('span')) { pickAv = 0; sel(); return; }
        const f = await new Promise((res) => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => res(i.files && i.files[0]); i.click(); });
        if (!f) return;
        t.classList.add('busy');
        try {
          const blob = await PBMedia.shrink(f, 400, true);
          pic = await PBMedia.upload(sb, 'op-guest/' + E.id, blob, 'face');
          saveG({ pic }); pickAv = 0; t.className = 'pl-pic has on'; t.innerHTML = '<img src="' + esc(pic) + '" alt=""><span>📷<b>Change</b></span>'; sel();
        } catch (err) { t.classList.remove('busy'); toast('Could not upload that photo'); }
        return;
      }
      pickAv = +t.dataset.av; sel();
    };
    sheet.querySelectorAll('input[name="rfPay"]').forEach((r) => { r.onchange = () => { method = r.value; $('rfQr').classList.toggle('hidden', method !== 'qr'); }; });
    $('plRf').onsubmit = async (e) => {
      e.preventDefault();
      if (me && !member) return profileWall(openRegister);
      const name = $('rfName').value.trim(), phone = me ? null : $('rfPhone').value.trim();
      const m = full ? (E.allow_venue_pay || !hasQr ? 'venue' : 'qr') : method;
      const ref = m === 'qr' && !full ? $('rfRef').value.trim() : null;
      if (m === 'qr' && !full && !ref) return toast(ERR.NEED_REF);
      const usePic = !me && !pickAv && pic;
      if (!me && !pickAv && !usePic) { toast('Upload a photo or pick an avatar'); return; }
      $('rfGo').disabled = true;
      const args = { p_event: E.id, p_name: name, p_phone: phone, p_method: full && m === 'qr' ? (E.allow_venue_pay ? 'venue' : 'qr') : m, p_ref: ref || (full && m === 'qr' ? 'WAITLIST' : null) };
      const { data, error } = await sb.rpc('dk_op_register', me ? args : Object.assign({ p_av: pickAv || (1 + (name.length % 15)), p_pic: usePic ? pic : null }, args));
      if (!me) saveG({ name, av: pickAv, pic });
      $('rfGo').disabled = false;
      if (error) return toast(errMsg(error));
      if (data && data.token) addToken(data.token);
      const s = data && data.status;
      openSheet('done', '<div class="bk-done"><div class="bk-done-ic">' + IC.check + '</div><h3>' + (s === 'confirmed' ? 'You’re in!' : s === 'waitlist' ? 'You’re on the waitlist' : 'Registration sent') + '</h3><p>'
        + (s === 'confirmed' ? 'See you at the courts. Scan the check-in QR when you arrive.' : s === 'waitlist' ? 'You’ll move up automatically if a slot opens. Check this page for updates.' : m === 'venue' ? 'Pay at the venue — the organizer will confirm your slot.' : 'The organizer will check your payment and confirm your slot.')
        + '</p>' + (me ? '' : '<p class="bk-fine">This browser remembers your registration. Open this same link to see your status.</p>') + '<button type="button" class="bk-btn wide" data-close>Done</button></div>');
      refreshPublic();
    };
  }
  async function cancelReg(r) {
    if (!r || !confirm('Cancel your registration? Your slot goes to the next player.')) return;
    const { error } = await sb.rpc('dk_op_reg_cancel', { p_id: r.id, p_token: r.token || null });
    if (error) return toast(errMsg(error));
    toast('Registration cancelled'); refreshPublic();
  }
  function askCode() {
    openSheet('code', sheetHead('Check in') + '<form class="bk-form" id="plCf"><p class="bk-muted">Scan the check-in QR at the venue with your phone camera — or type the 6-character code shown on it.</p>'
      + '<label class="bk-f"><span>Check-in code</span><input id="cfCode" maxlength="6" autocapitalize="characters" placeholder="e.g. 7K3F9A" required></label><button class="bk-btn wide" id="cfGo">Check in</button></form>');
    $('plCf').onsubmit = (e) => { e.preventDefault(); checkIn($('cfCode').value); };
  }
  async function checkIn(code) {
    const r = (D.mine || [])[0];
    if (!r) {
      if (!me && !tokens().length) { openSheet('ci', sheetHead('Check in') + '<div class="bk-signin"><p>Sign in with the account you registered with — or register first if you haven’t.</p><button class="bk-btn wide" id="ciSign" type="button">Sign in with Google</button><button class="bk-btn ghost wide" type="button" data-close>Register</button></div>'); $('ciSign').onclick = () => PBAuth.signIn(location.pathname + location.search); return; }
      return toast(ERR.NOT_REGISTERED);
    }
    const { data, error } = await sb.rpc('dk_op_checkin', { p_event: D.event.id, p_code: code, p_token: r.token || null });
    if (error) return toast(errMsg(error));
    const u = new URL(location.href); u.searchParams.delete('checkin'); history.replaceState(null, '', u.pathname + u.search);
    openSheet('done', '<div class="bk-done"><div class="bk-done-ic">' + IC.check + '</div><h3>You’re checked in, ' + esc((data && data.name) || '') + '!</h3><p>Watch the court board — you’ll hear your name and court when it’s your turn.</p><button type="button" class="bk-btn wide" data-close>OK</button></div>');
    refreshPublic();
  }
  async function shareLink(url, title) {
    try { if (navigator.share) { await navigator.share({ title, url }); return; } } catch (e) { return; }
    try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch (e) { prompt('Copy this link:', url); }
  }

  /* =====================================================================
   *  ORGANIZER HOME  /play/
   * ===================================================================== */
  const orgTabs = (on) => '<nav class="pl-tabs"><button type="button" data-t=""' + (on === 'home' ? ' class="on"' : '') + '>' + IC.cal + 'My sessions</button><button type="button" data-t="tab=plan"' + (on === 'plan' ? ' class="on"' : '') + '>' + IC.crown + 'Plan</button>' + (OPLOG ? '<button type="button" data-t="tab=log"' + (on === 'log' ? ' class="on"' : '') + '>' + IC.clock + 'Activity</button>' : '') + '<a href="/openplay.html">' + IC.play + 'Run courts</a></nav>';
  const bindTabs = () => document.querySelectorAll('.pl-tabs [data-t]').forEach((b) => { b.onclick = () => go(b.dataset.t); });
  // finished / cancelled sessions are deleted 30 days later (dk_op_purge, daily)
  let OPLOG = null;   // activity log + 30-day clean-up live on the server?
  async function hasLog() { if (OPLOG === null) { try { const { error } = await sb.from('dk_op_activity').select('id', { head: true, count: 'exact' }).limit(1); OPLOG = !error; } catch (e) { OPLOG = false; } } return OPLOG; }
  function delIn(e) {
    if (!OPLOG) return null;
    const end = new Date(e.ends_at || new Date(e.starts_at).getTime() + 6 * 3600e3).getTime();
    const base = e.status === 'cancelled' ? Math.min(end, new Date(e.updated_at || e.created_at).getTime()) : end;
    if (base > Date.now()) return null;
    return Math.max(0, Math.ceil((base + 30 * 86400e3 - Date.now()) / 86400e3));
  }
  async function archList() {
    const box = $('plArch'); if (!box) return;
    const { data, error } = await sb.from('dk_op_event_archive').select('*').eq('organizer', me.id).order('starts_at', { ascending: false }).limit(30);
    if (error || !data || !data.length || !$('plArch')) return;
    box.innerHTML = '<h2 class="pl-sub">Deleted sessions · records kept</h2><div class="pl-arch">' + data.map((a) => '<div class="pl-ar"><span class="pl-ev-d"><small>' + when(a.starts_at, { month: 'short' }) + '</small><b>' + when(a.starts_at, { day: 'numeric' }) + '</b><small>' + new Date(a.starts_at).getFullYear() + '</small></span>'
      + '<span class="pl-ev-t"><b>' + esc(a.title || 'Session') + '</b><small>' + (a.venue ? esc(a.venue) + ' · ' : '') + a.confirmed + ' players · ' + a.checked_in + ' checked in' + (Number(a.collected) ? ' · ' + peso(a.collected) + ' paid online/marked' : '') + '</small>'
      + '<span class="pl-ev-c"><i>' + (a.reason === 'auto' ? 'Auto-deleted' : 'Deleted') + ' ' + when(a.deleted_at, { month: 'short', day: 'numeric' }) + '</i></span></span></div>').join('') + '</div>';
  }
  /* activity log */
  const ACT = {
    event_created: ['Created the session', 'g'], event_edited: ['Edited the session', ''], event_open: ['Opened registration', 'g'], event_closed: ['Closed registration', 'y'], event_cancelled: ['Cancelled the session', 'r'],
    event_deleted: ['Deleted the session', 'r'], event_auto_deleted: ['Session auto-deleted (30 days after it ended)', 'r'],
    player_registered: ['registered', 'g'], player_waitlisted: ['joined the waitlist', 'y'], walk_in_added: ['added as a walk-in', 'g'], player_approved: ['approved', 'g'], player_promoted: ['moved up from the waitlist', 'g'],
    player_rejected: ['rejected', 'r'], player_cancelled: ['cancelled', 'r'], player_removed: ['removed', 'r'], marked_paid: ['marked paid', 'g'], marked_unpaid: ['marked unpaid', 'y'], checked_in: ['checked in', 'c'], check_in_undone: ['check-in undone', 'y']
  };
  let logEvent = '';
  async function viewLog() {
    $('plMain').innerHTML = '<div class="pl-head"><div><h1>Activity</h1><p class="bk-muted">Everything that happened in your sessions — kept for a year, even after a session is deleted.</p></div></div>' + orgTabs('log')
      + '<div class="pl-logbar"><select id="lgEv" data-nocaps><option value="">All sessions</option></select></div><div id="lgList"><div class="bk-loading"></div></div>';
    bindTabs();
    const { data, error } = await sb.from('dk_op_activity').select('id,event_id,event_title,action,detail,created_at').eq('organizer', me.id).order('created_at', { ascending: false }).limit(400);
    if (!$('lgList')) return;
    if (error) { $('lgList').innerHTML = '<div class="bk-empty pl-empty"><b>Activity log is not available yet</b></div>'; return; }
    const evs = {}; (data || []).forEach((r) => { if (r.event_id && !evs[r.event_id]) evs[r.event_id] = r.event_title || 'Session'; });
    $('lgEv').innerHTML += Object.keys(evs).map((id) => '<option value="' + id + '"' + (id === logEvent ? ' selected' : '') + '>' + esc(evs[id]) + '</option>').join('');
    const paint = () => {
      const rows = (data || []).filter((r) => !logEvent || r.event_id === logEvent);
      if (!rows.length) { $('lgList').innerHTML = '<div class="bk-empty pl-empty"><b>No activity yet</b><p>Registrations, approvals, payments, check-ins and session changes show up here.</p></div>'; return; }
      let day = '', h = '';
      rows.forEach((r) => {
        const d = when(r.created_at, { weekday: 'short', month: 'short', day: 'numeric' }); if (d !== day) { day = d; h += '<h3 class="pl-lgd">' + d + '</h3>'; }
        const a = ACT[r.action] || [r.action.replace(/_/g, ' '), ''], det = r.detail || {}, who = det.name ? '<b>' + esc(det.name) + '</b> ' : '';
        const extra = r.action === 'event_edited' && det.changed ? ' · ' + esc(det.changed.join(', ')) : det.method && r.action !== 'marked_paid' ? ' · ' + ({ qr: 'QR payment', venue: 'pay at venue', free: 'free' }[det.method] || '') : det.ref ? ' · ref ' + esc(det.ref) : '';
        h += '<div class="pl-lg"><i class="dot ' + a[1] + '"></i><span class="t">' + tm(r.created_at) + '</span><div><p>' + (r.action.indexOf('event_') === 0 ? a[0] : who + a[0]) + extra + '</p><small>' + esc(r.event_title || '') + '</small></div></div>';
      });
      $('lgList').innerHTML = h;
    };
    paint();
    $('lgEv').onchange = (e) => { logEvent = e.target.value; paint(); };
  }
  async function delEvent(E) {
    const live = new Date(E.ends_at || new Date(E.starts_at).getTime() + 6 * 3600e3).getTime() > Date.now() && E.status !== 'cancelled';
    if (!confirm('Delete “' + E.title + '”?\n\n' + (live ? 'It hasn’t finished yet — players who registered lose their slot. Tell them first if they paid you.\n\n' : '') + 'The page and registrations are removed.' + (OPLOG ? ' DinkyKong players keep their history, and the session stays in your activity log.' : ' This can’t be undone.'))) return;
    const { error } = await sb.from('dk_op_events').delete().eq('id', E.id); if (error) return toast(errMsg(error)); toast('Session deleted'); go('');
  }
  async function viewHome() {
    await hasLog();
    $('plMain').innerHTML = '<div class="pl-head"><div><h1>Open Play</h1><p class="bk-muted">Create sessions, take registrations and payments, check players in.</p></div><button type="button" class="bk-btn" id="plNew">' + IC.plus + 'New session</button></div>' + orgTabs('home') + '<div id="plPlan"></div><div id="plList"><div class="bk-loading"><span></span></div></div>';
    bindTabs(); $('plNew').onclick = () => go('new=1');
    const [pl, { data: evs }] = await Promise.all([getPlan(), sb.from('dk_op_events').select('*').eq('organizer', me.id).order('starts_at', { ascending: false }).limit(100)]);
    if (!$('plList')) return;
    $('plPlan').innerHTML = planStrip(pl);
    const pb = $('plPlanGo'); if (pb) pb.onclick = () => go('tab=plan');
    const ids = (evs || []).map((e) => e.id);
    let counts = {};
    if (ids.length) { const { data: regs } = await sb.from('dk_op_regs').select('event_id,status,checked_in_at').in('event_id', ids); (regs || []).forEach((r) => { const c = counts[r.event_id] = counts[r.event_id] || { in: 0, pend: 0, wait: 0, ci: 0 }; if (r.status === 'confirmed') c.in++; if (r.status === 'pending') c.pend++; if (r.status === 'waitlist') c.wait++; if (r.checked_in_at) c.ci++; }); }
    const now = Date.now(), up = [], past = [];
    (evs || []).forEach((e) => (new Date(e.ends_at || new Date(e.starts_at).getTime() + 6 * 3600e3).getTime() < now ? past : up).push(e));
    up.reverse();
    const sum = up.reduce((a, e) => { const c = counts[e.id] || {}; a.in += c.in || 0; a.pend += c.pend || 0; a.ci += c.ci || 0; return a; }, { in: 0, pend: 0, ci: 0 });
    const kp = (v, l, c) => '<div class="pl-kp' + (c ? ' ' + c : '') + '"><b>' + v + '</b><span>' + l + '</span></div>';
    const kpis = '<div class="pl-kps">' + kp(up.length, 'Upcoming sessions') + kp(sum.in, 'Players registered', 'g') + kp(sum.pend, 'To approve', sum.pend ? 'y' : '') + kp(past.length, 'Sessions run') + '</div>';
    const card = (e) => { const c = counts[e.id] || { in: 0, pend: 0, wait: 0 }; const st = eventState(e);
      return '<button type="button" class="pl-ev" data-e="' + e.id + '"><span class="pl-ev-d"><small>' + when(e.starts_at, { month: 'short' }) + '</small><b>' + when(e.starts_at, { day: 'numeric' }) + '</b><small>' + when(e.starts_at, { weekday: 'short' }) + '</small></span>'
        + '<span class="pl-ev-t"><b>' + esc(e.title) + '</b><small>' + tm(e.starts_at) + (e.venue ? ' · ' + esc(e.venue) : '') + ' · ' + e.courts + ' court' + (e.courts > 1 ? 's' : '') + '</small>'
        + '<span class="pl-ev-c"><i class="pl-pill ' + st[0] + '">' + st[1] + '</i><i>' + c.in + ' / ' + e.max_players + ' in</i>' + (c.pend ? '<i class="pend">' + c.pend + ' to approve</i>' : '') + (c.wait ? '<i>' + c.wait + ' waitlist</i>' : '') + (delIn(e) != null ? '<i class="del">Auto-deletes in ' + delIn(e) + ' day' + (delIn(e) === 1 ? '' : 's') + '</i>' : '') + '</span></span><span class="pl-ev-go">›</span></button>'; };
    $('plList').innerHTML = kpis + (up.length ? '<h2 class="pl-sub">Upcoming</h2><div class="pl-evs">' + up.map(card).join('') + '</div>' : '<div class="bk-empty pl-empty"><b>No upcoming sessions</b><p>Create a session, share its link, and players register and pay you directly.</p><button type="button" class="bk-btn" id="plNew2">' + IC.plus + 'Create your first session</button></div>')
      + (past.length ? '<h2 class="pl-sub">Past</h2>' + (OPLOG ? '<p class="pl-fine">Finished and cancelled sessions are deleted automatically 30 days later to save space. Players’ records and your activity log are kept.</p>' : '') + '<div class="pl-evs past">' + past.slice(0, 30).map(card).join('') + '</div>' : '')
      + '<div id="plArch"></div>';
    archList();
    const n2 = $('plNew2'); if (n2) n2.onclick = () => go('new=1');
    document.querySelectorAll('.pl-ev').forEach((b) => { b.onclick = () => go('e=' + b.dataset.e); });
  }
  function planStrip(p) {
    const free = p.tier === 'free';
    return '<div class="pl-plan ' + p.tier + '"><span class="pl-plan-ic">' + IC.crown + '</span><div><b>' + esc(tierLabel(p)) + '</b><small>'
      + (free ? (p.trial_used ? 'Upgrade for more courts, players and your own branding.' : 'Try everything free for 7 days — more courts, players and your club branding.') : p.tier === 'owner' ? 'Everything unlocked.' : 'Your logo and colours show on your invitations.')
      + '</small></div><button type="button" class="bk-btn ' + (free ? '' : 'ghost ') + 'sm" id="plPlanGo">' + (free ? (p.trial_used ? 'Upgrade' : 'Start free trial') : 'Plan') + '</button></div>';
  }

  /* ---------- editor ---------- */
  async function viewEditor(id) {
    $('plMain').innerHTML = '<div class="bk-loading"><span></span></div>';
    const pl = await getPlan();
    let E = null;
    if (id) { const { data } = await sb.from('dk_op_events').select('*').eq('id', id).eq('organizer', me.id).maybeSingle(); E = data; if (!E) { $('plMain').innerHTML = '<div class="bk-empty">Session not found.</div>'; return; } }
    const tmr = new Date(Date.now() + 86400e3), d0 = E ? manilaParts(E.starts_at) : { day: manilaParts(tmr).day, time: '16:00' }, d1 = E && E.ends_at ? manilaParts(E.ends_at).time : '20:00';
    const draft = E ? Object.assign({}, E) : { title: '', club: '', logo_url: null, color: '#39ff14', contact: '', venue: '', address: '', lat: null, lng: null, courts: Math.min(4, pl.courts || 4), max_players: Math.min(24, pl.players), fee: 0, skill: 'All levels', notes: '', pay_qr_url: null, pay_name: member.name, pay_number: '', allow_venue_pay: true, reclub_url: '', fb_url: '', status: 'open', slug: '' };
    if (!E) { const { data: last } = await sb.from('dk_op_events').select('club,logo_url,color,contact,venue,address,lat,lng,courts,max_players,fee,skill,pay_qr_url,pay_name,pay_number,allow_venue_pay,reclub_url,fb_url').eq('organizer', me.id).order('created_at', { ascending: false }).limit(1).maybeSingle(); if (last) Object.assign(draft, last); }
    const brandLock = !pl.branding;
    const maxC = pl.courts || 30;
    const f = (id2, label, val, attrs) => '<label class="bk-f"><span>' + label + '</span><input id="' + id2 + '" value="' + esc(val == null ? '' : val) + '" ' + (attrs || '') + '></label>';
    $('plMain').innerHTML = '<div class="pl-head"><div><button type="button" class="pl-back" id="edBack">' + IC.left + (E ? 'Back to session' : 'My sessions') + '</button><h1>' + (E ? 'Edit session' : 'New open play session') + '</h1></div></div>'
      + '<form id="edF" class="pl-ed" novalidate><div class="pl-ed-col">'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Session</h2></div>'
      + f('edTitle', 'Title', draft.title, 'maxlength="80" required placeholder="e.g. Saturday Night Open Play"')
      + '<div class="pl-row3">' + f('edDay', 'Date', d0.day, 'type="date" required') + f('edT0', 'Starts', d0.time, 'type="time" required') + f('edT1', 'Ends', d1, 'type="time"') + '</div>'
      + '<div class="pl-row3">' + f('edCourts', 'Courts', draft.courts, 'type="number" min="1" max="' + maxC + '" inputmode="numeric"') + f('edMax', 'Max players', draft.max_players, 'type="number" min="4" max="' + pl.players + '" inputmode="numeric"') + f('edFee', 'Fee per player (₱)', draft.fee, 'type="number" min="0" step="1" inputmode="decimal"') + '</div>'
      + (pl.tier === 'free' ? '<p class="pl-lock">' + IC.crown + '<span>Free plan: up to 2 courts and 16 players. <button type="button" class="bk-link" data-plan>Start a free trial or upgrade</button> for more.</span></p>' : '')
      + '<label class="bk-f"><span>Skill level</span><select id="edSkill">' + SKILLS.concat(SKILLS.includes(draft.skill) || !draft.skill ? [] : [draft.skill]).map((s) => '<option' + (s === (draft.skill || 'All levels') ? ' selected' : '') + '>' + esc(s) + '</option>').join('') + '</select></label>'
      + '<label class="bk-f"><span>Notes for players</span><textarea id="edNotes" maxlength="1000" rows="4" placeholder="Format, what to bring, house rules, parking…">' + esc(draft.notes || '') + '</textarea></label></section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Venue</h2></div>'
      + '<div class="pl-row2">' + f('edVenue', 'Venue name', draft.venue, 'maxlength="80" placeholder="e.g. Sunrise Pickleball Club"') + f('edAddr', 'Address', draft.address, 'maxlength="160" placeholder="Street, town"') + '</div>'
      + f('edMap', 'Google Maps link (optional)', '', 'type="url" maxlength="400" placeholder="Paste a Google Maps link to pin the exact spot"')
      + '<div class="pl-pin"><span id="edPin" class="bk-muted"></span><button type="button" class="bk-btn ghost sm" id="edLoc">Use my location</button><button type="button" class="bk-btn ghost sm" id="edPinClr">Clear pin</button></div></section>'
      + '</div><div class="pl-ed-col">'
      + '<section class="bk-card' + (brandLock ? ' pl-locked' : '') + '"><div class="bk-card-h"><h2>Club branding</h2>' + (brandLock ? '<small>' + IC.crown + ' Trial / paid</small>' : '') + '</div>'
      + '<div class="pl-brand"><button type="button" class="pl-logo-up" id="edLogo">' + (draft.logo_url ? '<img src="' + esc(draft.logo_url) + '" alt="">' : IC.img + '<small>Club logo</small>') + '</button><div class="pl-brand-f">'
      + f('edClub', 'Club name', draft.club, 'maxlength="60" placeholder="e.g. Tanauan Pickleball Club"')
      + '<div class="bk-f"><span>Brand colour</span><div class="pl-colors" id="edColors">' + COLORS.map((c) => '<button type="button" data-c="' + c + '" style="--c:' + c + '"' + (c === draft.color ? ' class="on"' : '') + ' aria-label="' + c + '"></button>').join('') + '<label class="pl-cpick" title="Custom colour"><input type="color" id="edColor" value="' + esc(draft.color || '#39ff14') + '"></label></div></div></div></div>'
      + (brandLock ? '<p class="pl-lock">' + IC.crown + '<span>Your logo, club name and colours show on the invitation during a trial or paid plan. <button type="button" class="bk-link" data-plan>See plans</button></span></p>' : '')
      + '<div class="pl-row2">' + f('edContact', 'Contact number', draft.contact, 'maxlength="40" inputmode="tel" placeholder="0917 123 4567"') + f('edFb', 'Facebook page', draft.fb_url, 'type="url" maxlength="300" placeholder="https://facebook.com/…"') + '</div>'
      + f('edReclub', 'Reclub event link (optional)', draft.reclub_url, 'type="url" maxlength="300" placeholder="https://reclub.co/…"') + '</section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>How players pay you</h2></div><p class="bk-muted">Payments go straight to you. DinkyKong never holds the money.</p>'
      + '<div class="pl-payq"><button type="button" class="pl-qr-up" id="edQr">' + (draft.pay_qr_url ? '<img src="' + esc(draft.pay_qr_url) + '" alt="">' : IC.qr + '<small>Upload your GCash / InstaPay QR</small>') + '</button><div>'
      + f('edPayName', 'Account name', draft.pay_name, 'maxlength="60"') + f('edPayNum', 'Account number', draft.pay_number, 'maxlength="40" inputmode="tel"') + '</div></div>'
      + '<label class="pl-check"><input type="checkbox" id="edVenuePay"' + (draft.allow_venue_pay ? ' checked' : '') + '><span>Also allow “pay at the venue” — you approve each player</span></label></section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Link</h2></div><label class="bk-f"><span>Session link</span><div class="pl-slug"><em>dinkykong.pro/play/</em><input id="edSlug" maxlength="48" value="' + esc(draft.slug || '') + '" placeholder="auto"></div></label>'
      + (E ? '<label class="bk-f"><span>Registration</span><select id="edStatus"><option value="open"' + (E.status === 'open' ? ' selected' : '') + '>Open</option><option value="closed"' + (E.status === 'closed' ? ' selected' : '') + '>Closed</option><option value="cancelled"' + (E.status === 'cancelled' ? ' selected' : '') + '>Cancelled</option></select></label>' : '') + '</section>'
      + '<div class="pl-ed-act"><button type="submit" class="bk-btn wide big" id="edSave">' + (E ? 'Save changes' : 'Create session') + '</button>' + (E ? '<button type="button" class="bk-btn ghost wide sm danger" id="edDel">Delete session</button>' : '') + '</div>'
      + '</div></form>';
    setBrand(draft.color);
    $('edBack').onclick = () => go(E ? 'e=' + E.id : '');
    document.querySelectorAll('[data-plan]').forEach((b) => { b.onclick = () => go('tab=plan'); });
    const pinTxt = () => { $('edPin').textContent = draft.lat != null ? 'Pinned: ' + (+draft.lat).toFixed(5) + ', ' + (+draft.lng).toFixed(5) : 'No map pin — players get directions to the address.'; };
    pinTxt();
    $('edMap').oninput = () => { const c = parseCoords($('edMap').value); if (c) { draft.lat = c[0]; draft.lng = c[1]; pinTxt(); toast('Pin set from the link'); } else if (/goo\.gl|maps\.app/.test($('edMap').value)) toast('Short links can’t be read — open it and copy the full link, or use your location at the venue'); };
    $('edLoc').onclick = () => { if (!navigator.geolocation) return toast('This browser can’t share its location'); toast('Finding your location…'); navigator.geolocation.getCurrentPosition((p) => { draft.lat = p.coords.latitude; draft.lng = p.coords.longitude; pinTxt(); toast('Pinned to where you are now'); }, () => toast('Location blocked'), { enableHighAccuracy: true, timeout: 15000 }); };
    $('edPinClr').onclick = () => { draft.lat = draft.lng = null; pinTxt(); };
    const pickColor = (c) => { draft.color = c; setBrand(c); document.querySelectorAll('#edColors [data-c]').forEach((b) => b.classList.toggle('on', b.dataset.c === c)); };
    document.querySelectorAll('#edColors [data-c]').forEach((b) => { b.onclick = () => pickColor(b.dataset.c); });
    $('edColor').oninput = (e) => pickColor(e.target.value);
    const up = async (kind, opts, done) => { try { toast('Uploading…'); const u = await PBMedia.pickAndUpload(sb, me.id, kind, opts); if (u) { done(u); toast('Uploaded'); } } catch (e) { toast(e.message === 'Pick a photo' ? 'Pick a photo' : 'Upload failed — try another photo'); } };
    $('edLogo').onclick = () => up('op-logo', { max: 512 }, (u) => { draft.logo_url = u; $('edLogo').innerHTML = '<img src="' + esc(u) + '" alt="">'; });
    $('edQr').onclick = () => up('op-qr', { max: 900 }, (u) => { draft.pay_qr_url = u; $('edQr').innerHTML = '<img src="' + esc(u) + '" alt="">'; });
    if (E) $('edDel').onclick = () => delEvent(E);
    $('edF').onsubmit = async (e) => {
      e.preventDefault();
      const title = $('edTitle').value.trim(); if (title.length < 2) { $('edTitle').focus(); return toast('Give the session a title'); }
      const day = $('edDay').value, t0 = $('edT0').value, t1 = $('edT1').value;
      if (!day || !t0) return toast('Set the date and start time');
      const starts = fromManila(day, t0); let ends = t1 ? fromManila(day, t1) : null;
      if (ends && new Date(ends) <= new Date(starts)) ends = new Date(new Date(ends).getTime() + 86400e3).toISOString();
      const courts = Math.max(1, Math.min(30, parseInt($('edCourts').value, 10) || 1)), maxP = Math.max(4, Math.min(300, parseInt($('edMax').value, 10) || 4));
      if (pl.courts && courts > pl.courts) return toast(pl.tier === 'free' ? 'Free plan: up to 2 courts — start a trial for more' : 'Your plan covers ' + pl.courts + ' courts');
      if (maxP > pl.players) return toast(ERR.PLAN_PLAYERS);
      const url = (v) => { v = v.trim(); return v ? (/^https:\/\//.test(v) ? v : 'https://' + v.replace(/^http:\/\//, '')) : null; };
      let sl = ($('edSlug').value || '').toLowerCase().trim().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
      if (!sl) sl = (title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'open-play') + '-' + day.slice(5).replace('-', '') + '-' + Math.random().toString(36).slice(2, 5);
      if (sl.length < 3) sl += '-op';
      const row = { slug: sl.slice(0, 48), title, club: $('edClub').value.trim() || null, logo_url: draft.logo_url || null, color: draft.color || null, contact: $('edContact').value.trim() || null,
        venue: $('edVenue').value.trim() || null, address: $('edAddr').value.trim() || null, lat: draft.lat, lng: draft.lng, starts_at: starts, ends_at: ends, courts, max_players: maxP,
        fee: Math.max(0, Number($('edFee').value) || 0), skill: $('edSkill').value, notes: $('edNotes').value.trim() || null, pay_qr_url: draft.pay_qr_url || null,
        pay_name: $('edPayName').value.trim() || null, pay_number: $('edPayNum').value.trim() || null, allow_venue_pay: $('edVenuePay').checked, reclub_url: url($('edReclub').value), fb_url: url($('edFb').value) };
      if (E) row.status = $('edStatus').value; else row.organizer = me.id;
      if (row.fee > 0 && !row.pay_qr_url && !row.pay_number && !row.allow_venue_pay) return toast('Add your payment QR, or allow paying at the venue');
      $('edSave').disabled = true;
      const r = E ? await sb.from('dk_op_events').update(row).eq('id', E.id).select('id').single() : await sb.from('dk_op_events').insert(row).select('id').single();
      $('edSave').disabled = false;
      if (r.error) return toast(errMsg(r.error));
      toast(E ? 'Saved' : 'Session created — share the link!'); go('e=' + r.data.id);
    };
  }
  function parseCoords(t) {
    t = String(t || '');
    const m = t.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || t.match(/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || t.match(/[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i) || t.match(/^\s*(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})\s*$/);
    if (!m) return null; const la = +m[1], ln = +m[2];
    return la >= -90 && la <= 90 && ln >= -180 && ln <= 180 ? [la, ln] : null;
  }

  /* ---------- manage one session ---------- */
  let M = null, regs = [], rFilter = 'all';
  async function viewManage(id) {
    $('plMain').innerHTML = '<div class="bk-loading"><span></span></div>';
    const [{ data: e }, pl] = await Promise.all([sb.from('dk_op_events').select('*').eq('id', id).eq('organizer', me.id).maybeSingle(), getPlan()]);
    if (!e) { $('plMain').innerHTML = '<div class="bk-empty"><b>Session not found</b><button class="bk-btn" type="button" id="mBack">My sessions</button></div>'; $('mBack').onclick = () => go(''); return; }
    M = e; setBrand(pl.branding && e.color ? e.color : '#39ff14');
    const link = location.origin + '/play/' + e.slug, st = eventState(e);
    $('plMain').innerHTML = '<div class="pl-head"><div><button type="button" class="pl-back" id="mBack">' + IC.left + 'My sessions</button><h1>' + esc(e.title) + '</h1>'
      + '<p class="bk-muted">' + dLong(e.starts_at) + ' · ' + tm(e.starts_at) + (e.ends_at ? ' – ' + tm(e.ends_at) : '') + (e.venue ? ' · ' + esc(e.venue) : '') + ' <i class="pl-pill ' + st[0] + '">' + st[1] + '</i></p></div>'
      + '<div class="pl-head-act"><a class="bk-btn ghost sm" href="/play/' + esc(e.slug) + '" target="_blank" rel="noopener">View page</a><button type="button" class="bk-btn ghost sm" id="mEdit">' + IC.edit + 'Edit</button><button type="button" class="bk-btn ghost sm danger" id="mDel">Delete</button><a class="bk-btn sm" href="/openplay.html?event=' + e.id + '">' + IC.play + 'Run courts</a></div></div>'
      + '<div class="pl-kpis" id="mKpis"></div>'
      + '<div class="pl-mgrid"><section class="bk-card"><div class="bk-card-h"><h2>Players</h2><div class="pl-filt" id="mFilt">' + [['all', 'All'], ['pending', 'To approve'], ['confirmed', 'Confirmed'], ['waitlist', 'Waitlist'], ['in', 'Checked in']].map((x) => '<button type="button" data-f="' + x[0] + '"' + (x[0] === rFilter ? ' class="on"' : '') + '>' + x[1] + '</button>').join('') + '</div></div>'
      + '<form class="pl-walk" id="mWalk" autocomplete="off"><input id="mWalkName" maxlength="40" placeholder="Add a walk-in player (checked in & paid)"><button class="bk-btn sm" type="submit">' + IC.plus + 'Add</button></form>'
      + '<div id="mRegs"><div class="bk-loading"><span></span></div></div></section>'
      + '<aside class="bk-side"><section class="bk-card"><div class="bk-card-h"><h2>Share</h2></div><div class="pl-linkbox"><span>' + esc(link.replace(/^https?:\/\//, '')) + '</span><button type="button" class="bk-btn sm" id="mCopy">Copy</button></div>'
      + '<div class="pl-shbtns"><button type="button" class="bk-btn ghost sm" id="mInvite">' + IC.img + 'Invitation image</button><button type="button" class="bk-btn ghost sm" id="mShare">' + IC.share + 'Share</button></div></section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>Check-in QR</h2></div><p class="bk-muted">Show this at the venue. Players scan it when they arrive and go straight into the queue.</p><div class="pl-ciqr" id="mCiQr"><div class="bk-loading"><span></span></div></div>'
      + '<button type="button" class="bk-btn ghost wide sm" id="mCiFull">' + IC.qr + 'Show full screen</button></section></aside></div>';
    $('mBack').onclick = () => go(''); $('mEdit').onclick = () => go('edit=' + e.id);
    $('mDel').onclick = () => delEvent(e);
    $('mCopy').onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Link copied'); } catch (x) { prompt('Copy this link:', link); } };
    $('mShare').onclick = () => shareLink(link, e.title);
    $('mInvite').onclick = () => invitationImage(e, pl);
    document.querySelectorAll('#mFilt button').forEach((b) => { b.onclick = () => { rFilter = b.dataset.f; document.querySelectorAll('#mFilt button').forEach((x) => x.classList.toggle('on', x === b)); paintRegs(); }; });
    $('mWalk').onsubmit = async (ev) => { ev.preventDefault(); const n = $('mWalkName').value.trim(); if (!n) return; const { error } = await sb.rpc('dk_op_walkin', { p_event: e.id, p_name: n, p_paid: true }); if (error) return toast(errMsg(error)); $('mWalkName').value = ''; toast(n + ' added'); loadRegs(); };
    const { data: code } = await sb.rpc('dk_op_event_code', { p_event: e.id });
    const ciUrl = link + '?checkin=' + code;
    qrLib().then(() => { $('mCiQr').innerHTML = '<div class="pl-qrimg">' + qrSvg(ciUrl) + '</div><div class="pl-ciqr-t"><small>Or type this code</small><b>' + esc(code) + '</b></div>'; }).catch(() => { $('mCiQr').innerHTML = '<p>Code: <b>' + esc(code) + '</b></p>'; });
    $('mCiFull').onclick = () => { qrLib().then(() => openSheet('ciqr', '<div class="pl-cifull">' + (pl.branding && e.logo_url ? '<img src="' + esc(e.logo_url) + '" alt="" class="pl-cifull-logo">' : '') + '<h2>' + esc(e.title) + '</h2><p>Scan to check in</p><div class="pl-qrimg big">' + qrSvg(ciUrl) + '</div><p>Code <b>' + esc(code) + '</b></p><button type="button" class="bk-btn ghost" data-close>Close</button></div>')); };
    await loadRegs();
    route.ch = sb.channel('opregs-' + e.id).on('postgres_changes', { event: '*', schema: 'public', table: 'dk_op_regs', filter: 'event_id=eq.' + e.id }, () => { clearTimeout(route.kick); route.kick = setTimeout(loadRegs, 400); }).subscribe();
  }
  async function loadRegs() {
    if (!M) return;
    const { data } = await sb.from('dk_op_regs').select('*').eq('event_id', M.id).order('created_at');
    regs = data || [];
    const mids = regs.map((r) => r.member_id).filter(Boolean);
    if (mids.length) { const { data: ms } = await sb.from('dk_members').select('id,handle,avatar_url').in('id', mids); const by = {}; (ms || []).forEach((m) => { by[m.id] = m; }); regs.forEach((r) => { r.m = by[r.member_id] || null; }); }
    paintRegs();
  }
  function paintRegs() {
    if (!$('mRegs')) return;
    const c = (s) => regs.filter((r) => r.status === s).length, inN = regs.filter((r) => r.checked_in_at && r.status === 'confirmed').length;
    const paidN = regs.filter((r) => r.paid && r.status === 'confirmed').length;
    $('mKpis').innerHTML = [['Confirmed', c('confirmed') + ' / ' + M.max_players], ['To approve', c('pending')], ['Waitlist', c('waitlist')], ['Checked in', inN], ['Collected', Number(M.fee) > 0 ? peso(paidN * M.fee) : '—']]
      .map((k, i) => '<div class="pl-kpi' + (i === 1 && c('pending') ? ' hot' : '') + '"><small>' + k[0] + '</small><b>' + k[1] + '</b></div>').join('');
    const list = regs.filter((r) => rFilter === 'all' ? !['cancelled', 'rejected'].includes(r.status) : rFilter === 'in' ? r.checked_in_at && r.status === 'confirmed' : r.status === rFilter);
    const pill = (r) => r.status === 'confirmed' ? (r.checked_in_at ? '<i class="pl-pill live">Checked in</i>' : '<i class="pl-pill ok">Confirmed</i>') : r.status === 'pending' ? '<i class="pl-pill pend">To approve</i>' : r.status === 'waitlist' ? '<i class="pl-pill wait">Waitlist</i>' : '<i class="pl-pill bad">' + r.status + '</i>';
    const pay = (r) => r.method === 'qr' ? 'QR · ref <b>' + esc(r.pay_ref || '') + '</b>' : r.method === 'venue' ? 'Pays at venue' : r.method === 'walkin' ? 'Walk-in' : 'Free';
    $('mRegs').innerHTML = list.length ? '<div class="pl-regs">' + list.map((r) => '<div class="pl-r" data-id="' + r.id + '"><span class="pl-av">' + avatar(r.m ? { name: r.name, avatar_url: r.m.avatar_url } : { name: r.name, av: r.av, avatar_url: r.pic }) + '</span>'
      + '<div class="pl-r-t"><b>' + esc(r.name) + '</b><small>' + (r.m ? '@' + esc(r.m.handle) : 'Guest' + (r.phone ? ' · <a href="tel:' + esc(r.phone) + '">' + esc(r.phone) + '</a>' : '')) + ' · ' + pay(r) + (r.paid ? ' · <em>paid</em>' : '') + '</small></div>'
      + pill(r) + '<div class="pl-r-a">'
      + (r.status === 'pending' ? '<button type="button" class="bk-btn sm" data-a="' + (Number(M.fee) > 0 ? 'paid' : 'approve') + '">' + (Number(M.fee) > 0 && r.method === 'qr' ? 'Paid · approve' : Number(M.fee) > 0 ? 'Approve' : 'Approve') + '</button><button type="button" class="bk-btn ghost sm" data-a="reject" title="Reject">' + IC.x + '</button>' : '')
      + (r.status === 'waitlist' ? '<button type="button" class="bk-btn ghost sm" data-a="approve">Let in</button>' : '')
      + (r.status === 'confirmed' && !r.checked_in_at ? '<button type="button" class="bk-btn ghost sm" data-a="checkin">Check in</button>' : '')
      + (r.status === 'confirmed' && r.checked_in_at ? '<button type="button" class="bk-btn ghost sm" data-a="uncheck" title="Undo check-in">Undo</button>' : '')
      + (r.status === 'confirmed' && Number(M.fee) > 0 && !r.paid ? '<button type="button" class="bk-btn ghost sm" data-a="paid">Mark paid</button>' : '')
      + (r.status === 'confirmed' ? '<button type="button" class="bk-btn ghost sm" data-a="reject" title="Remove">' + IC.x + '</button>' : '')
      + '</div></div>').join('') + '</div>' : '<p class="bk-muted pl-c">' + (rFilter === 'all' ? 'No registrations yet — share the link.' : 'Nobody here.') + '</p>';
    document.querySelectorAll('.pl-r [data-a]').forEach((b) => { b.onclick = async () => {
      const id = +b.closest('.pl-r').dataset.id, a = b.dataset.a, r = regs.find((x) => x.id === id);
      if (a === 'reject' && !confirm('Remove ' + r.name + ' from this session?')) return;
      b.disabled = true;
      const { error } = await sb.rpc('dk_op_reg_set', { p_id: id, p_action: a });
      if (error) { b.disabled = false; return toast(errMsg(error)); }
      loadRegs();
    }; });
  }

  /* ---------- personalized invitation image (1080 × 1350) ---------- */
  async function invitationImage(e, pl) {
    toast('Making your invitation…');
    try {
      await qrLib();
      const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
      const brand = pl.branding && e.color ? e.color : '#39ff14';
      const load = (src) => new Promise((res) => { if (!src) return res(null); const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
      const [logo, dk] = await Promise.all([load(pl.branding ? e.logo_url : null), load(DKLOGO)]);
      const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#0b1020'); bg.addColorStop(1, '#141c38'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
      g.globalAlpha = .22; const rg = g.createRadialGradient(W * .85, 120, 0, W * .85, 120, 700); rg.addColorStop(0, brand); rg.addColorStop(1, 'transparent'); g.fillStyle = rg; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
      g.fillStyle = brand; g.fillRect(0, 0, W, 14);
      const font = (w, s) => w + ' ' + s + 'px "Plus Jakarta Sans", system-ui, sans-serif';
      let y = 110;
      if (logo) { const s = 150; g.save(); g.beginPath(); g.roundRect(80, y, s, s, 34); g.clip(); g.fillStyle = '#0b1020'; g.fillRect(80, y, s, s); const r = Math.min(s / logo.width, s / logo.height); g.drawImage(logo, 80 + (s - logo.width * r) / 2, y + (s - logo.height * r) / 2, logo.width * r, logo.height * r); g.restore(); }
      g.fillStyle = '#9aa3bd'; g.font = font(700, 30); g.fillText('YOU’RE INVITED TO', logo ? 260 : 80, y + 58);
      g.fillStyle = '#fff'; g.font = font(800, 38); g.fillText(((pl.branding && e.club) || 'Open Play').slice(0, 34), logo ? 260 : 80, y + 108);
      y += 260;
      g.fillStyle = brand; g.font = font(800, 34); g.fillText('OPEN PLAY', 80, y);
      g.fillStyle = '#fff'; g.font = font(800, 84);
      const words = e.title.split(' '); let line = '', lines = [];
      words.forEach((w) => { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > W - 160) { lines.push(line); line = w; } else line = t; }); lines.push(line);
      lines.slice(0, 3).forEach((l) => { y += 96; g.fillText(l, 80, y); });
      y += 70;
      const row = (label, val) => { g.fillStyle = '#9aa3bd'; g.font = font(700, 26); g.fillText(label, 80, y); g.fillStyle = '#fff'; g.font = font(700, 40); g.fillText(val, 80, y + 50); y += 112; };
      row('WHEN', dShort(e.starts_at) + ' · ' + tm(e.starts_at) + (e.ends_at ? ' – ' + tm(e.ends_at) : ''));
      if (e.venue || e.address) row('WHERE', String(e.venue || e.address).slice(0, 40));
      row('FEE · LEVEL', (Number(e.fee) > 0 ? peso(e.fee) : 'Free') + ' · ' + (e.skill || 'All levels') + ' · ' + e.courts + ' courts');
      const qs = 300, qx = W - 80 - qs, qy = H - 80 - qs - 70;
      const q = qrcode(0, 'M'); q.addData(location.origin + '/play/' + e.slug); q.make(); const n = q.getModuleCount(), cell = (qs - 40) / n;
      g.fillStyle = '#fff'; g.beginPath(); g.roundRect(qx, qy, qs, qs, 24); g.fill(); g.fillStyle = '#0b1020';
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(qx + 20 + c * cell, qy + 20 + r * cell, Math.ceil(cell), Math.ceil(cell));
      g.fillStyle = '#fff'; g.font = font(800, 30); g.textAlign = 'center'; g.fillText('Scan to register', qx + qs / 2, qy + qs + 46); g.textAlign = 'left';
      g.fillStyle = '#9aa3bd'; g.font = font(600, 28); g.fillText('dinkykong.pro/play/' + e.slug, 80, H - 150);
      if (e.contact) { g.fillStyle = '#fff'; g.font = font(700, 32); g.fillText('Contact: ' + e.contact, 80, H - 200); }
      if (dk) g.drawImage(dk, 80, H - 112, 52, 52);
      g.fillStyle = '#9aa3bd'; g.font = font(600, 24); g.fillText('Powered by DinkyKong.pro', 146, H - 78);
      const url = cv.toDataURL('image/png');
      openSheet('inv', sheetHead('Invitation image') + '<img class="pl-inv" src="' + url + '" alt="Invitation"><a class="bk-btn wide" download="' + esc(e.slug) + '-invitation.png" href="' + url + '">' + IC.dl + 'Download image</a><p class="bk-fine">Post it on Facebook or your group chat. The QR opens the registration page.</p>');
    } catch (x) { toast('Couldn’t make the image — try again'); }
  }

  /* =====================================================================
   *  PLAN  /play/?tab=plan — free tier, 7-day trial, passes (per court), vouchers
   * ===================================================================== */
  const RATES = { day: [100, 'Daily', '1 day'], week: [500, 'Weekly', '7 days'], month: [1000, 'Monthly', '30 days'] };
  let buy = { kind: 'week', courts: 2 };
  async function viewPlan() {
    $('plMain').innerHTML = '<div class="pl-head"><div><h1>Open Play plan</h1><p class="bk-muted">Free for up to 2 courts. More courts, more players and your own branding with a trial or a pass.</p></div></div>' + orgTabs('plan') + '<div id="plBody"><div class="bk-loading"><span></span></div></div>';
    bindTabs();
    const [pl, { data: hist }] = await Promise.all([getPlan(), sb.from('dk_op_passes').select('*').eq('organizer', me.id).order('created_at', { ascending: false }).limit(30)]);
    if (!$('plBody')) return;
    const pend = (hist || []).find((p) => p.status === 'pending');
    const amt = () => RATES[buy.kind][0] * buy.courts;
    const today = manilaParts(new Date()).day;
    $('plBody').innerHTML = '<section class="bk-card pl-cur ' + pl.tier + '"><div class="pl-cur-ic">' + IC.crown + '</div><div><small>Your plan</small><b>' + esc(tierLabel(pl)) + '</b>'
      + '<span>' + (pl.tier === 'free' ? 'Up to 2 courts and 16 players per session · DinkyKong look on your invitation' : (pl.courts ? 'Up to ' + pl.courts + ' courts' : 'Unlimited courts') + ' · up to ' + pl.players + ' players · your logo and colours') + '</span></div>'
      + (pl.tier === 'free' && !pl.trial_used ? '<button type="button" class="bk-btn" id="plTrial">Start 7-day free trial</button>' : '') + '</section>'
      + '<div class="pl-plans">' + Object.keys(RATES).map((k) => '<button type="button" class="pl-pk' + (buy.kind === k ? ' on' : '') + '" data-k="' + k + '"><small>' + RATES[k][1].toUpperCase() + '</small><b>' + peso(RATES[k][0]) + '</b><span>per court · ' + RATES[k][2] + '</span>'
        + (k === 'week' ? '<i>Save 29%</i>' : k === 'month' ? '<i>Save 67%</i>' : '') + '</button>').join('') + '</div>'
      + '<div class="pl-split"><section class="bk-card"><div class="bk-card-h"><h2>Buy a pass</h2></div>'
      + (pend ? '<div class="pl-me pend"><b>Payment waiting for approval</b><span>' + peso(pend.amount) + ' · ' + pend.courts + ' court' + (pend.courts > 1 ? 's' : '') + ' · ' + RATES[pend.kind][1] + ' · ref ' + esc(pend.reference) + '</span><p>DinkyKong will confirm it shortly. Your pass starts once approved.</p></div>'
        : '<form class="bk-form" id="plBuy"><div class="pl-row2"><label class="bk-f"><span>Courts you’ll use</span><input id="byCourts" type="number" min="1" max="30" value="' + buy.courts + '" inputmode="numeric"></label>'
        + '<label class="bk-f"><span>Starts on</span><input id="byStart" type="date" min="' + today + '" value="' + today + '"></label></div>'
        + '<div class="bk-qr"><img src="/icons/instapay-qr.png" alt="DinkyKong InstaPay QR"><div class="bk-qr-t"><small>Scan with GCash, Maya or any bank app</small><b id="byAmt">' + peso(amt()) + '</b><span id="byWhat">' + buy.courts + ' court' + (buy.courts > 1 ? 's' : '') + ' × ' + peso(RATES[buy.kind][0]) + ' · ' + RATES[buy.kind][2] + '</span></div>'
        + '<label class="bk-f"><span>Reference number</span><input id="byRef" maxlength="40" required placeholder="From your payment receipt"></label></div>'
        + '<button type="submit" class="bk-btn wide" id="byGo">Send payment for approval</button><p class="bk-fine">You’re charged for the courts you actually use. Need more courts later? Buy another pass — passes add up.</p></form>')
      + '</section><aside class="bk-side"><section class="bk-card"><div class="bk-card-h"><h2>Have a voucher?</h2></div><form class="pl-walk" id="plVc"><input id="vcCode" maxlength="24" placeholder="DK-XXXXXXXX" autocapitalize="characters"><button class="bk-btn sm" type="submit">Redeem</button></form></section>'
      + '<section class="bk-card"><div class="bk-card-h"><h2>History</h2></div>' + ((hist || []).length ? '<div class="pl-hist">' + hist.map((p) => '<div><b>' + (p.kind === 'trial' ? 'Free trial' : p.kind === 'voucher' ? 'Voucher ' + esc(p.voucher_code || '') : RATES[p.kind][1] + ' pass · ' + p.courts + ' court' + (p.courts > 1 ? 's' : '')) + '</b>'
        + '<small>' + dShort(p.starts_at) + (p.ends_at ? ' – ' + dShort(p.ends_at) : ' · no end') + (p.amount > 0 ? ' · ' + peso(p.amount) : '') + '</small><i class="pl-pill ' + (p.status === 'approved' ? 'ok' : p.status === 'pending' ? 'pend' : 'bad') + '">' + p.status + '</i></div>').join('') + '</div>' : '<p class="bk-muted">No passes yet.</p>') + '</section></aside></div>';
    const t = $('plTrial'); if (t) t.onclick = async () => { t.disabled = true; const { error } = await sb.rpc('dk_op_trial_start'); if (error) { t.disabled = false; return toast(errMsg(error)); } toast('Your 7-day free trial has started!'); viewPlan(); };
    document.querySelectorAll('.pl-pk').forEach((b) => { b.onclick = () => { buy.kind = b.dataset.k; document.querySelectorAll('.pl-pk').forEach((x) => x.classList.toggle('on', x === b)); paintAmt(); }; });
    const paintAmt = () => { if (!$('byAmt')) return; $('byAmt').textContent = peso(amt()); $('byWhat').textContent = buy.courts + ' court' + (buy.courts > 1 ? 's' : '') + ' × ' + peso(RATES[buy.kind][0]) + ' · ' + RATES[buy.kind][2]; };
    if ($('plBuy')) {
      $('byCourts').oninput = () => { buy.courts = Math.max(1, Math.min(30, parseInt($('byCourts').value, 10) || 1)); paintAmt(); };
      $('plBuy').onsubmit = async (e) => {
        e.preventDefault(); const ref = $('byRef').value.trim().replace(/\s+/g, '');
        if (!/^[A-Za-z0-9-]{4,40}$/.test(ref)) return toast(ERR.NEED_REF);
        $('byGo').disabled = true;
        const { error } = await sb.rpc('dk_op_pass_buy', { p_kind: buy.kind, p_courts: buy.courts, p_start: $('byStart').value || null, p_ref: ref });
        $('byGo').disabled = false; if (error) return toast(errMsg(error));
        toast('Payment sent — DinkyKong will approve it shortly'); viewPlan();
      };
    }
    $('plVc').onsubmit = async (e) => { e.preventDefault(); const c = $('vcCode').value.trim(); if (!c) return; const { error } = await sb.rpc('dk_op_voucher_redeem', { p_code: c }); if (error) return toast(errMsg(error)); toast('Voucher redeemed!'); viewPlan(); };
  }
})();
