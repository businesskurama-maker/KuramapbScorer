/* DinkyKong home: Community feed (public), member posts with photos, owner announcements, shared match results,
 * likes and comments, court links, and the member's profile with the official DUPR rating slot. */
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const home = $('chooser'); if (!home || !$('hfList') || !window.PBAuth || !PBAuth.enabled) return;
  const PAGE = 10, MAXPAGES = 10, BUCKET = 'dk-social';
  let page = 1, pages = 1;
  let sb = null, me = null, member = null, admin = false, filter = 'all', posts = [], liked = new Set(), more = true, loading = false, photo = null, openComments = new Set();

  /* ---------- helpers ---------- */
  const ago = (t) => { const s = Math.max(1, (Date.now() - new Date(t)) / 1000); return s < 60 ? 'now' : s < 3600 ? Math.floor(s / 60) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : s < 604800 ? Math.floor(s / 86400) + 'd' : new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }); };
  const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
  const COLORS = ['#39ff14', '#00e5ff', '#ffd400', '#ff9f43', '#b26bff', '#ff5ad1', '#7bed9f'];
  const colorOf = (id) => { let h = 0; String(id || '').split('').forEach((c) => { h = (h * 31 + c.charCodeAt(0)) | 0; }); return COLORS[Math.abs(h) % COLORS.length]; };
  const avatar = (m, cls) => m && m.avatar_url ? '<img class="' + (cls || 'hf-av') + '" src="' + esc(m.avatar_url) + '" alt="" loading="lazy" referrerpolicy="no-referrer">'
    : '<span class="' + (cls || 'hf-av') + '" style="background:' + colorOf(m && m.id) + '">' + esc(initials(m && m.name)) + '</span>';
  const dupr = (m) => m && m.dupr_doubles ? '<span class="hf-dupr" title="Official DUPR doubles rating"><img src="icons/dupr.webp" alt="DUPR" width="14" height="14"> ' + Number(m.dupr_doubles).toFixed(3) + '</span>' : '';
  const toast = (t) => { let e = $('hfToast'); if (!e) { e = document.createElement('div'); e.id = 'hfToast'; e.className = 'hf-toast'; home.appendChild(e); } e.textContent = t; e.classList.add('on'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('on'), 2600); };
  const linkify = (s) => esc(s).replace(/\bhttps:\/\/[^\s<]+/g, (u) => '<a href="' + u + '" target="_blank" rel="noopener nofollow ugc">' + u.replace(/^https:\/\//, '') + '</a>');
  const errMsg = (e) => { const m = String((e && e.message) || e || ''); return m.includes('RATE_LIMIT') ? 'Slow down a little — try again later' : m.includes('duplicate key') && m.includes('handle') ? 'That username is taken' : 'Something went wrong — try again'; };

  // every photo: WebP, at most 200 KB (JPEG only on browsers that cannot make WebP, e.g. older iPhones)
  const MAXB = 200 * 1024;
  const toBlob = (cv, type, q) => new Promise((r) => cv.toBlob(r, type, q));
  async function shrink(file, max) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('image')); i.src = url; });
      let side = Math.min(max, Math.max(img.naturalWidth, img.naturalHeight));
      for (let pass = 0; pass < 8; pass++) {
        const k = side / Math.max(img.naturalWidth, img.naturalHeight);
        const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(img.naturalWidth * k)); cv.height = Math.max(1, Math.round(img.naturalHeight * k));
        const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, cv.width, cv.height);
        for (const q of [0.82, 0.72, 0.62, 0.52]) {
          let b = await toBlob(cv, 'image/webp', q);
          if (b && b.type !== 'image/webp') b = await toBlob(cv, 'image/jpeg', q);   // no WebP encoder on this browser
          if (b && b.size <= MAXB) return b;
        }
        side = Math.round(side * 0.8);
      }
      throw new Error('image');
    } finally { URL.revokeObjectURL(url); }
  }

  async function upload(blob, kind) {
    const path = me.id + '/' + kind + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + (blob.type === 'image/jpeg' ? '.jpg' : '.webp');
    const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || 'image/webp', upsert: false });
    if (error) throw error;
    return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  }

  // a face photo: centre square, 400 px, ≤ 200 KB. Signed-in people upload to their own folder; guests to the open play's folder
  async function squareFace(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('image')); i.src = url; });
      const s0 = Math.min(img.naturalWidth, img.naturalHeight); let side = Math.min(400, s0);
      for (let pass = 0; pass < 5; pass++) {
        const cv = document.createElement('canvas'); cv.width = cv.height = side; const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high';
        g.drawImage(img, (img.naturalWidth - s0) / 2, (img.naturalHeight - s0) / 2, s0, s0, 0, 0, side, side);
        for (const q of [0.84, 0.72, 0.6]) { let b = await toBlob(cv, 'image/webp', q); if (b && b.type !== 'image/webp') b = await toBlob(cv, 'image/jpeg', q); if (b && b.size <= MAXB) return b; }
        side = Math.round(side * 0.8);
      }
      throw new Error('image');
    } finally { URL.revokeObjectURL(url); }
  }
  async function uploadFace(file, code) {
    const blob = await squareFace(file);
    const path = (me ? me.id + '/avatar-' : 'op-guest/' + code + '/face-') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + (blob.type === 'image/jpeg' ? '.jpg' : '.webp');
    const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || 'image/webp', upsert: false, cacheControl: '31536000' });
    if (error) throw error;
    return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  }
  const pickFile = () => new Promise((res) => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => res(i.files && i.files[0]); i.click(); });
  const guestSaved = () => { try { return JSON.parse(localStorage.getItem('dk.op.guest')) || {}; } catch (e) { return {}; } };

  /* ---------- court links ---------- */
  async function loadCourts() {
    const [{ data }, { data: vs }] = await Promise.all([sb.from('dk_courts').select('id,name,town,url,badge,color,active,logo_url').order('sort').order('id'), sb.from('dk_venues').select('slug,name,address,logo_url,color,trial_until,paid_until,published,featured,verified').eq('featured', true).limit(40)]);
    const live = (v) => v.featured && v.published !== false && (new Date(v.trial_until) > new Date() || (v.paid_until && new Date(v.paid_until).getTime() + 2 * 86400e3 > Date.now()));
    const list = (vs || []).filter(live).map((v) => ({ name: v.name, town: (v.address || '').split(',').slice(-1)[0].trim(), url: location.origin + '/book/' + v.slug, color: v.color || '#39ff14', logo_url: v.logo_url, own: true, verified: v.verified }))
      .concat((data || []).filter((c) => c.active));
    const badge = (c) => c.logo_url ? '<span class="hf-cb logo"><img src="' + esc(c.logo_url) + '" alt="' + esc(c.name) + ' logo" loading="lazy"></span>'
      : '<span class="hf-cb" style="background:' + esc(c.color) + '">' + esc(c.badge || initials(c.name)) + '</span>';
    $('hfCourts').innerHTML = list.map((c) => '<a class="hf-court" href="' + esc(c.url) + '"' + (c.own ? '' : ' target="_blank" rel="noopener"') + '>' + badge(c) + '<span class="hf-ct"><b>' + esc(c.name) + (c.verified ? '<svg class="hf-vb" viewBox="0 0 24 24" aria-label="Verified court"><path fill="#22d3ee" d="M12 1.8l2.4 1.9 3-.3 1.1 2.8 2.8 1.1-.3 3 1.9 2.4-1.9 2.4.3 3-2.8 1.1-1.1 2.8-3-.3L12 22.2l-2.4-1.9-3 .3-1.1-2.8-2.8-1.1.3-3L1.1 12 3 9.6l-.3-3 2.8-1.1 1.1-2.8 3 .3z"/><path d="m8 12.2 2.6 2.6L16.2 9" fill="none" stroke="#06110a" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>' : '') + '</b><small>' + esc([c.town, c.url.replace(/^https:\/\//, '').replace(/\/$/, '')].filter(Boolean).join(' · ')) + '</small></span><i>BOOK</i></a>').join('')
      + (admin ? '<button type="button" class="hf-court add" id="hfCourtAdd" title="Add a court link">＋<span>Add court</span></button>' : '');
    $('hfCourts').classList.toggle('hidden', !list.length && !admin);
    $('hfCourts').classList.toggle('many', list.length > 3);   // more than 3 featured: they drift slowly to the left
    if (admin) $('hfCourtAdd').onclick = addCourt;
  }
  async function addCourt() {
    const name = prompt('Court name (shown on the home screen):'); if (!name) return;
    const url = prompt('Booking link (https://…):', 'https://'); if (!url || !/^https:\/\/\S+\.\S+/.test(url)) { toast('The link must start with https://'); return; }
    const town = prompt('Town (optional):', '') || '';
    const { error } = await sb.from('dk_courts').insert({ name: name.trim().slice(0, 40), url: url.trim(), town: town.trim().slice(0, 40), badge: initials(name).slice(0, 2), color: '#5b2a9c', sort: 10 });
    if (error) { toast(errMsg(error)); return; } toast('Court link added'); loadCourts();
  }

  /* ---------- feed ---------- */
  const SEL = 'id,kind,body,photo_url,result,meta,pinned,created_at,author:dk_members!dk_posts_author_fkey(id,handle,name,avatar_url,dupr_doubles,home_court),reacts:dk_likes(kind,user_id),comments:dk_comments(count)';
  async function load(reset) {
    if (filter === 'rank') { loadRank(); return; }
    if (loading) return; loading = true;
    if (reset) page = 1;
    let q = sb.from('dk_posts').select(SEL, { count: 'exact' }).eq('archived', false).order('pinned', { ascending: false }).order('created_at', { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
    if (filter === 'members') q = q.in('kind', ['post', 'result']);
    if (filter === 'following') { if (!me) { loading = false; $('hfList').innerHTML = '<div class="hf-empty">Sign in to see posts from players you follow.</div>'; return; } const { data: fl } = await sb.from('dk_follows').select('followee').eq('follower', me.id).limit(500); q = q.in('author', [me.id].concat((fl || []).map((x) => x.followee))).neq('kind', 'announcement'); }
    if (filter === 'ann') q = q.eq('kind', 'announcement');
    const { data, error, count } = await q;
    loading = false;
    if (error) { if (reset) $('hfList').innerHTML = '<div class="hf-empty">The community can’t load right now. Check the internet connection.</div>'; return; }
    posts = data || [];
    pages = Math.max(1, Math.min(MAXPAGES, Math.ceil((count || posts.length) / PAGE)));
    render();
  }
  function resultHtml(r) {
    const w = r.winner === 1 ? 1 : 0, l = 1 - w, side = (t) => (r.players && r.players[t] || []).filter(Boolean).join(' & ') || (r.teams && r.teams[t]) || '';
    const games = (r.games || []).map((g) => (w === 0 ? g[0] + '–' + g[1] : g[1] + '–' + g[0])).join(' · ');
    return '<div class="hf-res"><div class="hf-rl"><small>MATCH RESULT' + (r.where ? ' · ' + esc(r.where) : '') + '</small><b>' + esc(side(w)) + ' <span>def.</span> ' + esc(side(l)) + '</b>' +
      (r.teams && (r.players && r.players[w] && r.players[w].filter(Boolean).length) ? '<small class="hf-rt">' + esc(r.teams[w]) + ' vs ' + esc(r.teams[l]) + '</small>' : '') + '</div><div class="hf-rs">' + esc(games) + '</div></div>';
  }
  /* reactions: heart, pickleball, funny, thumbs up — one per member, tap again to remove */
  const PB_SVG = '<svg class="rx-pb" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#d7ff1f" stroke="#8fae00" stroke-width="1.3"/><g fill="#6f8a00"><circle cx="8.2" cy="8" r="1.4"/><circle cx="13.6" cy="6.8" r="1.4"/><circle cx="17.2" cy="11.6" r="1.4"/><circle cx="11.4" cy="12" r="1.4"/><circle cx="7" cy="14.4" r="1.4"/><circle cx="13" cy="17.2" r="1.4"/></g></svg>';
  const RX = { heart: ['❤️', 'Love'], pickle: [PB_SVG, 'Pickleball'], funny: ['😂', 'Funny'], thumbs: ['👍', 'Like'] };
  const RX_ORDER = ['heart', 'pickle', 'funny', 'thumbs'];
  const rxIcon = (k) => (k === 'pickle' ? PB_SVG : '<span class="rx-e">' + RX[k][0] + '</span>');
  function reactHtml(p) {
    const list = p.reacts || [], mine = me && (list.find((r) => r.user_id === me.id) || {}).kind;
    const counts = {}; list.forEach((r) => { counts[r.kind] = (counts[r.kind] || 0) + 1; });
    const top = RX_ORDER.filter((k) => counts[k]).sort((x, y) => counts[y] - counts[x]).slice(0, 3);
    return '<span class="rx"><button type="button" class="rx-btn' + (mine ? ' on' : '') + '" data-react="' + p.id + '" aria-haspopup="true">' + (mine ? rxIcon(mine) + ' ' + RX[mine][1] : '♡ React') + '</button>'
      + '<span class="rx-pick hidden" id="rxp' + p.id + '" role="menu">' + RX_ORDER.map((k) => '<button type="button" data-rx="' + k + '" data-p="' + p.id + '" title="' + RX[k][1] + '" aria-label="' + RX[k][1] + '" class="' + (mine === k ? 'on' : '') + '">' + rxIcon(k) + '</button>').join('') + '</span></span>'
      + (list.length ? '<span class="rx-sum" title="' + RX_ORDER.filter((k) => counts[k]).map((k) => RX[k][1] + ' ' + counts[k]).join(' · ') + '">' + top.map(rxIcon).join('') + '<b>' + list.length + '</b></span>' : '');
  }
  function pagerHtml() {
    if (pages <= 1) return '<div class="hf-end">You’re all caught up</div>';
    let h = '<nav class="hf-pager" aria-label="Feed pages"><button type="button" data-pg="' + (page - 1) + '"' + (page <= 1 ? ' disabled' : '') + ' aria-label="Newer">‹</button>';
    for (let i = 1; i <= pages; i++) h += '<button type="button" data-pg="' + i + '" class="' + (i === page ? 'on' : '') + '"' + (i === page ? ' aria-current="page"' : '') + '>' + i + '</button>';
    return h + '<button type="button" data-pg="' + (page + 1) + '"' + (page >= pages ? ' disabled' : '') + ' aria-label="Older">›</button></nav>';
  }
  const findPost = (id) => posts.find((x) => x.id === id) || album.find((x) => x.id === id);
  function refresh() { render(); if (viewPost) showPost(viewPost); }

  function postHtml(p) {
    const a = p.author || {}, ann = p.kind === 'announcement', joined = p.kind === 'joined', nC = (p.comments && p.comments[0] && p.comments[0].count) || 0;
    const mine = me && a.id === me.id;
    const head = ann ? '<img class="hf-av" src="icons/dinkykong-logo.png" alt=""><div class="hf-who"><b>DinkyKong</b><span class="hf-badge">ANNOUNCEMENT</span>' + (p.pinned ? '<span class="hf-meta">Pinned</span>' : '') + '<span class="hf-meta">· ' + ago(p.created_at) + '</span></div>'
      : '<button type="button" class="hf-ub" data-u="' + esc(a.id || '') + '" aria-label="' + esc(a.name || 'Member') + ' profile">' + avatar(a) + '</button><div class="hf-who"><button type="button" class="hf-un" data-u="' + esc(a.id || '') + '">' + esc(a.name || 'Member') + '</button>' + (joined ? '<span class="hf-joined">joined the DinkyKong community 🎉</span>' : dupr(a)) + '<span class="hf-meta">@' + esc(a.handle || '') + (joined && a.home_court ? ' · ' + esc(a.home_court) : '') + ' · ' + ago(p.created_at) + '</span></div>';
    const menu = (mine || admin) || me ? '<div class="hf-more"><button type="button" class="hf-dots" data-menu="' + p.id + '" aria-label="More">⋯</button><div class="hf-menu hidden" id="hfm' + p.id + '">' +
      ((mine || admin) && !joined ? '<button type="button" data-del="' + p.id + '">Delete' + (p.photo_url ? ' post &amp; photo' : '') + '</button>' : '') +
      (admin && ann ? '<button type="button" data-pin="' + p.id + '" data-v="' + (p.pinned ? 0 : 1) + '">' + (p.pinned ? 'Unpin' : 'Pin to top') + '</button>' : '') +
      (!mine ? '<button type="button" data-rep="' + p.id + '">Report</button>' : '') + '</div></div>' : '';
    return '<article class="hf-post' + (ann ? ' ann' : '') + (p.kind === 'result' ? ' res' : '') + (joined ? ' joined' : '') + '" data-id="' + p.id + '">' +
      '<div class="hf-ph">' + head + menu + '</div>' +
      (p.body ? '<p class="hf-body">' + linkify(p.body) + '</p>' : '') +
      (p.result ? resultHtml(p.result) : '') +
      (p.kind === 'reclub' && p.meta ? reclubHtml(p.meta) : '') +
      (p.photo_url ? '<button type="button" class="hf-img" data-zoom="' + esc(p.photo_url) + '"><img src="' + esc(p.photo_url) + '" alt="Photo posted by ' + esc(ann ? 'DinkyKong' : a.name) + '" loading="lazy"></button>' : '') +
      (joined ? '<p class="hf-body hf-welcome">Say hi and welcome ' + esc((a.name || 'them').split(' ')[0]) + ' to the court!</p>' : '') +
      '<div class="hf-acts">' + reactHtml(p) + '<button type="button" data-com="' + p.id + '">Comment' + (nC ? ' · ' + nC : '') + '</button><button type="button" data-share="' + p.id + '">Share</button></div>' +
      (openComments.has(p.id) ? '<div class="hf-coms" id="hfc' + p.id + '"><div class="hf-empty sm">Loading comments…</div></div>' : '') +
      '</article>';
  }
  function render() {
    $('hfList').innerHTML = schedStripHtml() + (posts.length ? posts.map(postHtml).join('') + pagerHtml()
      : '<div class="hf-empty">' + (filter === 'ann' ? 'No announcements yet.' : filter === 'following' ? 'No posts yet from players you follow. Find players in You → People.' : 'No posts yet. Be the first to share a match or an open play invite!') + '</div>');
    openComments.forEach((id) => loadComments(id));
  }

  /* ---------- comments ---------- */
  async function loadComments(id) {
    const boxes = document.querySelectorAll('[id="hfc' + id + '"]'); if (!boxes.length) return;
    const { data } = await sb.from('dk_comments').select('id,body,created_at,author:dk_members!dk_comments_author_fkey(id,handle,name,avatar_url)').eq('post_id', id).order('created_at').limit(50);
    const html = (data || []).map((c) => '<div class="hf-com">' + avatar(c.author, 'hf-av sm') + '<div><button type="button" class="hf-un" data-u="' + esc(c.author && c.author.id || '') + '">' + esc(c.author && c.author.name) + '</button> <span class="hf-meta">' + ago(c.created_at) + '</span>' +
      (me && ((c.author && c.author.id === me.id) || admin) ? ' <button type="button" class="hf-cdel" data-cdel="' + c.id + '" data-p="' + id + '">Delete</button>' : '') + '<p>' + linkify(c.body) + '</p></div></div>').join('') +
      (member ? '<form class="hf-cform" data-cf="' + id + '"><input type="text" maxlength="500" placeholder="Write a comment…" aria-label="Write a comment"><button type="submit">Send</button></form>'
        : '<button type="button" class="hf-join sm" data-join="1">' + (me ? 'Create your profile to comment' : 'Sign in to comment') + '</button>');
    boxes.forEach((x) => { x.innerHTML = html; });
  }

  /* ---------- actions (one listener for the whole feed) ---------- */
  async function postClick(e) {
    const u = e.target.closest('[data-u]'); if (u && u.dataset.u) { openMember(u.dataset.u); return; }
    const b = e.target.closest('button'); if (!b) { document.querySelectorAll('.hf-menu, .rx-pick').forEach((m) => m.classList.add('hidden')); return; }
    const d = b.dataset;
    if (d.pg) { const n = Number(d.pg); if (n >= 1 && n <= pages && n !== page) { page = n; await load(false); const f = $('homeFeed'); if (f) f.scrollTop = 0; } return; }
    if (d.react) { if (!member) { needMember(); return; } const art = b.closest('article'), m = art ? art.querySelector('.rx-pick') : $('rxp' + d.react); const was = m && m.classList.contains('hidden'); document.querySelectorAll('.rx-pick, .hf-menu').forEach((x) => x.classList.add('hidden')); if (m) m.classList.toggle('hidden', !was); return; }
    if (d.rx) {
      if (!member) { needMember(); return; }
      const id = Number(d.p), p = findPost(id); if (!p) return;
      const list = p.reacts || (p.reacts = []), cur = list.find((r) => r.user_id === me.id);
      let r;
      if (cur && cur.kind === d.rx) { p.reacts = list.filter((x) => x !== cur); refresh(); r = await sb.from('dk_likes').delete().eq('post_id', id).eq('user_id', me.id); }
      else if (cur) { cur.kind = d.rx; refresh(); r = await sb.from('dk_likes').update({ kind: d.rx }).eq('post_id', id).eq('user_id', me.id); }
      else { list.push({ kind: d.rx, user_id: me.id }); refresh(); r = await sb.from('dk_likes').insert({ post_id: id, kind: d.rx }); }
      if (r && r.error) { toast(errMsg(r.error)); load(false); }
      return;
    }
    if (d.menu) { const art = b.closest('article'), m = art ? art.querySelector('.hf-menu') : $('hfm' + d.menu); const was = m.classList.contains('hidden'); document.querySelectorAll('.hf-menu').forEach((x) => x.classList.add('hidden')); m.classList.toggle('hidden', !was); return; }
    if (d.join) { needMember(); return; }
    if (d.zoom) { zoom(d.zoom); return; }
    if (d.com) { const id = Number(d.com); if (openComments.has(id)) openComments.delete(id); else openComments.add(id); refresh(); return; }
    if (d.share) {
      const url = location.origin + '/?post=' + d.share;
      try { if (navigator.share) await navigator.share({ title: 'DinkyKong', url }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } } catch (x) {}
      return;
    }
    if (d.del) { await deletePost(Number(d.del)); return; }
    if (d.pin) { const { error } = await sb.rpc('dk_pin_post', { p_id: Number(d.pin), p_pin: d.v === '1' }); if (error) toast(errMsg(error)); else load(true); return; }
    if (d.rep) {
      if (!me) { needMember(); return; }
      const why = prompt('Why are you reporting this post? (optional)'); if (why === null) return;
      const { error } = await sb.from('dk_reports').insert({ post_id: Number(d.rep), reason: why.slice(0, 200) });
      toast(error ? errMsg(error) : 'Thanks — the DinkyKong owner will review it'); document.querySelectorAll('.hf-menu').forEach((m) => m.classList.add('hidden')); return;
    }
    if (d.cdel) { if (!confirm('Delete this comment?')) return; const { error } = await sb.rpc('dk_delete_comment', { p_id: Number(d.cdel) }); if (error) toast(errMsg(error)); else { const p = findPost(Number(d.p)); if (p && p.comments && p.comments[0]) p.comments[0].count--; refresh(); } }
  }
  $('hfList').addEventListener('click', postClick);
  async function postSubmit(e) {
    const f = e.target.closest('[data-cf]'); if (!f) return; e.preventDefault();
    const inp = f.querySelector('input'), body = inp.value.trim(); if (!body) return;
    inp.disabled = true;
    const id = Number(f.dataset.cf);
    const { error } = await sb.from('dk_comments').insert({ post_id: id, author: me.id, body });
    inp.disabled = false;
    if (error) { toast(errMsg(error)); return; }
    const p = findPost(id); if (p) { p.comments = p.comments && p.comments[0] ? p.comments : [{ count: 0 }]; p.comments[0].count++; }
    refresh();
  }
  $('hfList').addEventListener('submit', postSubmit);
  function zoom(src) {
    let z = $('hfZoom'); if (!z) { z = document.createElement('button'); z.type = 'button'; z.id = 'hfZoom'; z.className = 'hf-zoom'; z.setAttribute('aria-label', 'Close photo'); home.appendChild(z); z.onclick = () => z.classList.add('hidden'); }
    z.innerHTML = '<img src="' + esc(src) + '" alt="">'; z.classList.remove('hidden');
  }

  /* ---------- DinkyKong rankings ---------- */
  let rankKind = 'D';
  async function loadRank() {
    const list = $('hfList');
    list.innerHTML = '<div class="hf-empty">Loading rankings…</div>';
    const { data, error } = await sb.from('dk_ratings').select('rating,wins,losses,games,member:dk_members(id,name,handle,avatar_url)').eq('kind', rankKind).gt('games', 0).order('rating', { ascending: false }).order('wins', { ascending: false }).limit(50);
    if (filter !== 'rank') return;
    const rows = (data || []).filter((r) => r.member);
    list.innerHTML = '<div class="rk-board"><div class="rk-head"><b>DinkyKong ranking</b><div class="rk-seg" role="tablist"><button type="button" data-k="D" class="' + (rankKind === 'D' ? 'on' : '') + '">Doubles</button><button type="button" data-k="S" class="' + (rankKind === 'S' ? 'on' : '') + '">Singles</button></div></div>'
      + (error ? '<div class="hf-empty">Rankings can’t load right now.</div>' : rows.length ? '<ol class="rk-list">' + rows.map((r, i) => '<li class="' + (me && r.member.id === me.id ? 'me' : '') + '" data-u="' + esc(r.member.id) + '" tabindex="0"><span class="rk-n">' + (i + 1) + '</span>' + avatar(r.member, 'hf-av sm') + '<span class="rk-who"><b>' + esc(r.member.name) + '</b><small>@' + esc(r.member.handle) + '</small></span><span class="rk-wl">' + r.wins + '–' + r.losses + '</span><span class="rk-r">' + r.rating + '</span></li>').join('') + '</ol>'
        : '<div class="hf-empty">No ranked ' + (rankKind === 'D' ? 'doubles' : 'singles') + ' games yet. Members check in to Open Play or a scoreboard match by QR, and every game they play counts.</div>')
      + '<p class="rk-foot">Everyone starts at 1000. Beat a higher-rated side to gain more. Guests are not ranked. Separate from the official DUPR rating.</p></div>';
    list.querySelectorAll('.rk-seg button').forEach((b) => b.onclick = () => { rankKind = b.dataset.k; loadRank(); });
  }

  /* ---------- QR scanner: join open play / a match, host open play, or connect to a scoreboard ---------- */
  const PEND = 'dk.pendingCode';
  function setPending(x) { try { if (x) localStorage.setItem(PEND, JSON.stringify(Object.assign({ at: Date.now() }, x))); else localStorage.removeItem(PEND); } catch (e) {} }
  function getPending() { try { const x = JSON.parse(localStorage.getItem(PEND)); return x && Date.now() - x.at < 30 * 60000 ? x : null; } catch (e) { return null; } }
  async function act(x) {
    if (!x) { toast('That is not a DinkyKong QR'); return; }
    if (x.url) { location.href = x.url; return; }
    if (!member && x.join && !x.slot && !x.member) { guestJoin(x); return; }
    if (!member) { setPending(x); needMember(); toast(me ? 'Create your player profile, then you will be checked in' : 'Sign in, then you will be checked in'); return; }
    setPending(null);
    try {
      if (x.host) { const r = await PBRank.claim(x.host); toast('You are hosting ' + (r && r.name ? r.name : 'this open play') + ' — games now count for ranking'); }
      else consent(x);
    } catch (e) { toast(PBRank.msg(e)); }
  }
  // not a full DinkyKong member yet: join an open play with a name + one of the 6 DK avatars
  async function guestJoin(x) {
    let info = null;
    try { info = await PBRank.peek(x.join); } catch (e) {}
    if (!info) { toast('That code has ended or is not valid'); return; }
    if (info.status !== 'open') { toast('That session has ended'); return; }
    if (info.kind !== 'open') { setPending(x); needMember(); toast('Sign in to join this ranked match'); return; }
    const G = 'dk.op.guest'; const saved = guestSaved();
    let av = saved.av || 0, pic = saved.pic || null;
    const nm0 = saved.name || (me && me.user_metadata && me.user_metadata.full_name ? String(me.user_metadata.full_name).split(' ')[0] : '');
    const b = $('psBody'); b.onclick = null; b.onsubmit = null; viewPost = null; albumOf = null; sheet.classList.remove('hidden');
    const title = '<div class="gj-h"><img src="icons/dinkykong-logo.png" alt=""><div><small>OPEN PLAY</small><b>' + esc(info.name || 'Open play') + '</b>' + (info.host ? '<span>host @' + esc(info.host.handle) + '</span>' : '') + '</div></div>';
    const form = () => {
      b.innerHTML = '<form class="gj" id="gjForm">' + title
        + '<label class="gj-l">Your name<input id="gjName" data-nocaps maxlength="24" autocomplete="given-name" placeholder="e.g. Marco" value="' + esc(nm0) + '" required></label>'
        + '<div class="gj-l">Upload your photo or pick an avatar</div><div class="gj-av">'
        + '<button type="button" data-av="pic" class="gj-pic' + (pic ? ' has' + (!av ? ' on' : '') : '') + '" aria-label="Upload my photo">' + (pic ? '<img src="' + esc(pic) + '" alt="">' : '') + '<span>📷<b>' + (pic ? 'Change' : 'My photo') + '</b></span></button>'
        + PBRank.AVATARS.map((u, i) => '<button type="button" data-av="' + (i + 1) + '"' + (av === i + 1 ? ' class="on"' : '') + ' aria-label="Avatar ' + (i + 1) + '"><img src="' + u + '" alt=""></button>').join('') + '</div>'
        + '<p class="gj-f gj-hint">' + (me ? 'Your photo is also saved to your DinkyKong profile.' : 'Your photo is kept for your DinkyKong profile when you sign up.') + '</p>'
        + '<button class="hm-btn gj-go" id="gjGo" type="submit">Join the line</button>'
        + '<p class="gj-f">Have a DinkyKong account? <button type="button" class="gj-link" id="gjSign">' + (me ? 'Make my player profile' : 'Sign in') + '</button> to use your own photo and get ranked.</p></form>';
      b.querySelector('.gj-av').onclick = async (e) => {
        const t = e.target.closest('button[data-av]'); if (!t) return;
        if (t.dataset.av === 'pic') {
          if (pic && !t.classList.contains('on') && !e.target.closest('span')) { av = 0; b.querySelectorAll('.gj-av button').forEach((y) => y.classList.toggle('on', y === t)); return; }
          const f = await pickFile(); if (!f) return;
          t.classList.add('busy');
          try {
            pic = await uploadFace(f, x.join);
            if (me && member) { const r = await sb.from('dk_members').update({ avatar_url: pic, updated_at: new Date().toISOString() }).eq('id', me.id).select().single(); if (!r.error) member = r.data; }
            try { localStorage.setItem(G, JSON.stringify(Object.assign(guestSaved(), { pic }))); } catch (e2) {}
            av = 0; t.className = 'gj-pic has on'; t.innerHTML = '<img src="' + esc(pic) + '" alt=""><span>📷<b>Change</b></span>';
            b.querySelectorAll('.gj-av button').forEach((y) => y.classList.toggle('on', y === t));
          } catch (err) { t.classList.remove('busy'); toast('Could not upload that photo'); }
          return;
        }
        av = +t.dataset.av; b.querySelectorAll('.gj-av button').forEach((y) => y.classList.toggle('on', y === t));
      };
      $('gjSign').onclick = () => { closeSheet(); setPending(Object.assign({ member: 1 }, x)); needMember(); };
      $('gjForm').onsubmit = async (e) => {
        e.preventDefault();
        const name = $('gjName').value.trim();
        if (!name) { $('gjName').focus(); return; }
        const usePic = !av && pic;
        if (!av && !usePic) { toast('Upload a photo or pick an avatar'); b.querySelector('.gj-av').classList.add('flash'); setTimeout(() => b.querySelector('.gj-av').classList.remove('flash'), 900); return; }
        $('gjGo').disabled = true;
        try {
          const r = await PBRank.guestJoin(x.join, name, av || (1 + (name.length % 15)), usePic ? pic : null);
          try { localStorage.setItem(G, JSON.stringify({ name, av, pic })); } catch (e2) {}
          done(r);
        } catch (err) { $('gjGo').disabled = false; toast(PBRank.msg(err)); }
      };
    };
    const done = (r) => {
      b.innerHTML = '<div class="gj gj-ok">' + title + '<img class="gj-me" src="' + esc(r.pic || PBRank.AVATARS[(r.av || av || 1) - 1]) + '" alt=""><h3>' + esc(r.name) + '</h3><p>You’re checked in. Watch the court screen — your name and avatar show up when you’re called to a court.</p>'
        + '<div class="hm-row"><button type="button" class="hm-btn" id="gjOk">Done</button><button type="button" class="hm-btn ghost" id="gjEdit">Change name / avatar</button></div>'
        + '<button type="button" class="gj-link gj-leave" id="gjLeave">Leave this open play</button></div>';
      $('gjOk').onclick = () => closeSheet();
      $('gjEdit').onclick = form;
      $('gjLeave').onclick = async () => { if (!confirm('Leave this open play?')) return; try { await PBRank.guestLeave(x.join); } catch (e) {} closeSheet(); toast('You left the open play'); };
    };
    form();
  }
  // every ranked check-in needs the player's own OK that the game will be recorded
  async function consent(x) {
    let info = null;
    try { info = await PBRank.peek(x.join); } catch (e) {}
    if (!info) { toast('That code has ended or is not valid'); return; }
    if (info.status !== 'open') { toast('That session has ended'); return; }
    const match = info.kind === 'match', taken = (info.slots || []).indexOf(x.slot) >= 0;
    const b = $('psBody'); b.onclick = null; b.onsubmit = null; viewPost = null; albumOf = null; sheet.classList.remove('hidden');
    b.innerHTML = '<div class="rk-consent"><h3>★ Ranked game</h3>'
      + (x.slot ? '<div class="rk-c-spot"><b>P' + x.slot + '</b><span>' + (x.slot <= 2 ? 'Left team' : 'Right team') + (info.mode === 'S' ? ' · singles' : ' · doubles') + (info.name ? '<br><small>' + esc(info.name) + '</small>' : '') + '</span></div>'
        : '<div class="rk-c-spot"><span><b style="font-size:20px">' + esc(info.name || (match ? 'Scoreboard match' : 'Open play')) + '</b><br><small>' + (match ? 'Scoreboard match' : 'Open play') + (info.host ? ' · host @' + esc(info.host.handle) : '') + '</small></span></div>')
      + (!match ? '<div class="gj-mine"><img id="rkPicI" src="' + esc((member && member.avatar_url) || 'icons/av/av1.webp') + '" alt="" referrerpolicy="no-referrer"><span>This photo shows on the courts and TV board.</span><button type="button" class="gj-link" id="rkPic">Change photo</button></div>' : '')
      + '<p>This is a <b>ranking recording</b> game. By joining you agree that:</p><ul><li>the result of ' + (match ? 'this match' : 'every game you play in this session') + ' is recorded to your DinkyKong ranking (' + (info.mode === 'S' ? 'singles' : 'doubles') + '),</li><li>your name and rating are shown on the scoreboard and on DinkyKong,</li><li>wins raise your rating and losses lower it,</li><li>if every player has connected DUPR, the result is also sent to DUPR (about 30 minutes after the match).</li></ul>'
      + (taken ? '<p style="color:#ff9b8f">Spot P' + x.slot + ' is already taken by another player. If that is wrong, ask the scorer to free it.</p>' : '')
      + '<div class="hm-row"><button type="button" class="hm-btn" id="rkAgree">I agree, join</button><button type="button" class="hm-btn ghost" id="rkNo">Cancel</button></div></div>';
    $('rkNo').onclick = () => { closeSheet(); toast('Not joined'); };
    if ($('rkPic')) $('rkPic').onclick = async () => {
      const f = await pickFile(); if (!f) return;
      $('rkPic').textContent = 'Uploading…';
      try {
        const url = await uploadFace(f, x.join);
        const r = await sb.from('dk_members').update({ avatar_url: url, updated_at: new Date().toISOString() }).eq('id', me.id).select().single();
        if (r.error) throw r.error; member = r.data; $('rkPicI').src = url; toast('Profile photo saved');
      } catch (e) { toast('Could not upload that photo'); }
      $('rkPic').textContent = 'Change photo';
    };
    $('rkAgree').onclick = async () => {
      $('rkAgree').disabled = true;
      try {
        const r = await PBRank.join(x.join, x.slot, true);
        closeSheet(); toast('Joined' + (x.slot ? ' as P' + x.slot : '') + (r && r.name ? ' · ' + r.name : '') + ' ✓ ranked');
      } catch (e) { $('rkAgree').disabled = false; toast(PBRank.msg(e)); }
    };
  }
  function openScanner() {
    if (!member) { needMember(); return; }
    PBRank.scan((text) => act(PBRank.parse(text)), { title: 'Scan QR', hint: 'Open Play check-in, a match QR, the host QR or a scoreboard’s QR.' });
  }

  /* ---------- filter tabs ---------- */
  home.querySelector('.hf-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-f]'); if (!b) return; filter = b.dataset.f;
    home.querySelectorAll('.hf-tabs button').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', on); });
    load(true);
  });

  /* ---------- composer ---------- */
  const ta = $('hfText');
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(160, ta.scrollHeight) + 'px'; });
  $('hfFile').onchange = async (e) => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    if (!/^image\//.test(f.type)) { toast('Pick a photo'); return; }
    try { photo = await shrink(f, 1600); $('hfPrevImg').src = URL.createObjectURL(photo); $('hfPrev').classList.remove('hidden'); } catch (x) { toast('Could not read that photo'); }
  };
  $('hfPrevX').onclick = () => { photo = null; $('hfPrev').classList.add('hidden'); };
  $('hfAnn').onchange = () => $('hfPinWrap').classList.toggle('hidden', !$('hfAnn').checked);
  $('hfCompose').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!member) { needMember(); return; }
    const body = ta.value.trim(); if (!body && !photo) { ta.focus(); return; }
    const btn = $('hfPost'); btn.disabled = true; btn.textContent = 'Posting…';
    try {
      const photo_url = photo ? await upload(photo, 'post') : null;
      const ann = admin && $('hfAnn').checked;
      const { error } = await sb.from('dk_posts').insert({ author: me.id, kind: ann ? 'announcement' : 'post', body, photo_url, pinned: ann && $('hfPin').checked });
      if (error) throw error;
      ta.value = ''; ta.style.height = ''; photo = null; $('hfPrev').classList.add('hidden'); $('hfAnn').checked = false; $('hfPin').checked = false; $('hfPinWrap').classList.add('hidden');
      toast(ann ? 'Announcement posted' : 'Posted'); load(true); loadMe();
    } catch (x) { toast(errMsg(x)); }
    btn.disabled = false; btn.textContent = 'Post';
  });
  $('hfJoin').onclick = needMember;

  /* ---------- profile (You) ---------- */
  function showTab(t) {
    home.dataset.tab = t;
    $('homeTabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  }
  $('homeTabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (b) showTab(b.dataset.t); });
  $('homeMeChip').onclick = () => showTab('me');
  function needMember() {
    showTab('me');
    const el = $('homeMe'); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 900);
    if (!me) toast('Sign in with Google to join the community');
    else if (!member) { const n = $('pfName'); if (n) n.focus(); }
  }
  let stats = null;
  async function loadMe() {
    if (!member) return;
    const [{ count: posts }, { count: results }] = await Promise.all([
      sb.from('dk_posts').select('id', { count: 'exact', head: true }).eq('author', me.id).in('kind', ['post', 'announcement']),
      sb.from('dk_posts').select('id', { count: 'exact', head: true }).eq('author', me.id).eq('kind', 'result')]);
    stats = { posts: posts || 0, results: results || 0 }; renderMe(); loadPeople();
    try {
      const [{ data: rr }, dRank, sRank] = await Promise.all([sb.from('dk_ratings').select('kind,rating,wins,losses,games').eq('member_id', me.id), PBRank.rankOf(me.id, 'D'), PBRank.rankOf(me.id, 'S')]);
      ratings = { D: null, S: null }; (rr || []).forEach((r) => { ratings[r.kind] = r; });
      if (ratings.D) ratings.D.rank = dRank; if (ratings.S) ratings.S.rank = sRank;
      renderMe();
    } catch (e) {}
  }
  let ratings = null, ppl = null;
  async function loadPeople() { if (!member) return; try { const { data } = await sb.rpc('dk_people_stats', { p_member: me.id }); ppl = data; renderMe(); } catch (e) {} }
  function rankCell(label, r, cls) {
    return '<span>' + label + ' <i class="' + cls + '">' + (r && r.games ? r.rating : '—') + '</i><small>' + (r && r.games ? (r.rank ? '#' + r.rank + ' · ' : '') + r.wins + '–' + r.losses : 'unranked') + '</small></span>';
  }
  function renderMe() {
    const b = $('hmBody');
    $('homeMeChip').innerHTML = member ? avatar(member, 'hf-av sm') + '<span>' + esc(member.name.split(' ')[0]) + '</span>' + (ppl && ppl.requests ? '<i class="hm-dot" title="Buddy requests">' + ppl.requests + '</i>' : '') : me ? '<span>Create profile</span>' : '<span>Sign in</span>';
    $('hfMyAv').innerHTML = member ? avatar(member, 'hf-av') : '';
    $('hfMyAv').classList.toggle('on', !!member);
    $('hfCompose').classList.toggle('guest', !member);
    $('hfJoin').classList.toggle('hidden', !!member);
    $('hfJoin').textContent = me ? 'Create your profile to post, like and comment' : 'Sign in to post, like and comment';
    $('hfAnnWrap').classList.toggle('hidden', !admin);
    if (!me) {
      b.innerHTML = '<div class="hm-card hm-join"><img src="icons/dinkykong-logo.png" alt=""><b>Join the DinkyKong community</b><p>Check in to open play by QR, earn your DinkyKong ranking, post matches and photos.</p><div id="hmGoogle" class="hm-google"></div><button type="button" class="hm-btn" id="hmSignIn">Continue with Google</button></div>';
      PBAuth.mountGoogleButton($('hmGoogle')).then((ok) => { if (ok) $('hmSignIn').classList.add('hidden'); });
      $('hmSignIn').onclick = () => PBAuth.signIn(location.pathname + '?home=me');
      return;
    }
    if (!member || editing) { b.innerHTML = formHtml(); bindForm(); return; }
    const m = member;
    b.innerHTML = profileHtml(m, { mine: true, counts: ppl || {}, posts: stats ? stats.posts : null, results: stats ? stats.results : 0 }) + ratingsHtml(m, ratings, true);
    $('hmEdit').onclick = () => { editing = true; renderMe(); };
    $('hmScan').onclick = openScanner;
    $('hmOut').onclick = async () => { if (confirm('Sign out of DinkyKong on this device?')) await PBAuth.signOut(); };
  }
  let editing = false, pendingAv = null, pendingCover = null;
  function formHtml() {
    const m = member || {}, u = (PBAuth.profile || {}), nm = m.name || u.full_name || '';
    const handle = m.handle || String(nm || (me.email || '').split('@')[0]).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20);
    return '<form class="hm-card hm-form" id="pfForm"><b>' + (member ? 'Edit profile' : 'Create your player profile') + '</b>' +
      (me && me.email ? '<span class="hm-mail">Signed in as ✉ ' + esc(me.email) + '</span>' : '') +
      '<label class="hm-pic cover"><span>Featured photo</span><img id="pfCoverPrev" ' + (m.cover_url ? 'src="' + esc(m.cover_url) + '"' : 'class="hidden"') + ' alt=""><input type="file" id="pfCover" accept="image/*" hidden><i>Change</i></label>' +
      '<label class="hm-pic av"><span>Profile photo</span><img id="pfAvPrev" src="' + esc(m.avatar_url || (!member && guestSaved().pic) || u.avatar_url || 'icons/icon-192.png') + '" alt="" referrerpolicy="no-referrer"><input type="file" id="pfAv" accept="image/*" hidden><i>Change</i></label>' +
      '<label class="hm-f"><span>Name</span><input id="pfName" maxlength="40" required value="' + esc(nm) + '"></label>' +
      '<label class="hm-f"><span>Username</span><input id="pfHandle" maxlength="20" required pattern="[a-z0-9_]{3,20}" value="' + esc(String(handle).toLowerCase()) + '" autocapitalize="none" spellcheck="false"><small>Lowercase only: a–z, 0–9 or _ (3–20)</small></label>' +
      '<label class="hm-f"><span>Home court</span><input id="pfCourt" maxlength="40" value="' + esc(m.home_court || '') + '" placeholder="e.g. YEPJO Courts"></label>' +
      '<label class="hm-f"><span>Reclub profile link (optional)</span><input id="pfReclub" type="url" maxlength="300" value="' + esc(m.reclub_url || '') + '" placeholder="https://reclub.co/…" autocapitalize="none" spellcheck="false"></label>' +
      '<label class="hm-f"><span>Short bio</span><textarea id="pfBio" maxlength="160" rows="2" placeholder="Playing style, level, looking for partners…">' + esc(m.bio || '') + '</textarea></label>' +
      '<div class="hm-row"><button type="submit" class="hm-btn" id="pfSave">' + (member ? 'Save' : 'Create profile') + '</button>' + (member ? '<button type="button" class="hm-btn ghost" id="pfCancel">Cancel</button>' : '<button type="button" class="hm-btn ghost" id="hmOut2">Sign out</button>') + '</div>' +
      '<small class="hm-note">Your profile, posts and photos are public on dinkykong.pro.</small></form>';
  }
  function bindForm() {
    pendingAv = null; pendingCover = null;
    $('pfHandle').addEventListener('input', (e) => { e.target.value = e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''); });
    $('pfAv').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { pendingAv = await shrink(f, 400); $('pfAvPrev').src = URL.createObjectURL(pendingAv); } catch (x) { toast('Could not read that photo'); } };
    $('pfCover').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { pendingCover = await shrink(f, 1400); const i = $('pfCoverPrev'); i.src = URL.createObjectURL(pendingCover); i.classList.remove('hidden'); } catch (x) { toast('Could not read that photo'); } };
    if ($('pfCancel')) $('pfCancel').onclick = () => { editing = false; renderMe(); };
    if ($('hmOut2')) $('hmOut2').onclick = () => PBAuth.signOut();
    $('pfForm').onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('pfSave'); btn.disabled = true; btn.textContent = 'Saving…';
      try {
        const row = { name: $('pfName').value.trim(), handle: $('pfHandle').value.trim().toLowerCase(), home_court: $('pfCourt').value.trim(), bio: $('pfBio').value.trim() };
        if (!/^[a-z0-9_]{3,20}$/.test(row.handle)) throw new Error('handle');
        const rc = $('pfReclub').value.trim(); if (rc && !RECLUB_RE.test(rc)) throw new Error('reclub'); row.reclub_url = rc || null;
        if (pendingAv) row.avatar_url = await upload(pendingAv, 'avatar');
        else if (!member && guestSaved().pic) row.avatar_url = guestSaved().pic;
        else if (!member && PBAuth.profile && PBAuth.profile.avatar_url) row.avatar_url = PBAuth.profile.avatar_url;
        if (pendingCover) row.cover_url = await upload(pendingCover, 'cover');
        const r = member ? await sb.from('dk_members').update(Object.assign(row, { updated_at: new Date().toISOString() })).eq('id', me.id).select().single()
          : await sb.from('dk_members').insert(Object.assign(row, { id: me.id })).select().single();
        if (r.error) throw r.error;
        member = r.data; editing = false; toast(member ? 'Profile saved' : 'Welcome!'); renderMe(); loadMe(); load(true);
        if (getPending()) act(getPending());
      } catch (x) { toast(String(x.message) === 'handle' ? 'Username: 3–20 letters, numbers or _' : String(x.message) === 'reclub' ? 'Reclub link must start with https://reclub.co/' : errMsg(x)); btn.disabled = false; btn.textContent = member ? 'Save' : 'Create profile'; }
    };
  }

  /* ---------- people: follow, play buddies, find players ---------- */
  const sheet = document.createElement('div'); sheet.className = 'ps hidden'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true');
  sheet.innerHTML = '<div class="ps-box"><button type="button" class="ps-x" aria-label="Close">✕</button><div class="ps-body" id="psBody"></div></div>';
  home.appendChild(sheet);
  const closeSheet = () => { sheet.classList.add('hidden'); viewPost = null; albumOf = null; };
  sheet.querySelector('.ps-x').onclick = closeSheet;
  sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.classList.contains('hidden')) closeSheet(); });
  const MSEL = 'id,name,handle,avatar_url,cover_url,bio,home_court,dupr_doubles,dupr_singles,dupr_id,featured,reclub_url';
  const prow = (m, extra) => (m ? '<li><button type="button" class="ps-m" data-u="' + esc(m.id) + '">' + avatar(m, 'hf-av sm') + '<span><b>' + esc(m.name) + '</b><small>@' + esc(m.handle) + '</small></span></button>' + (extra || '') + '</li>' : '');
  async function relAct(id, what) {
    if (!member) { closeSheet(); needMember(); return false; }
    let r;
    if (what === 'follow') r = await sb.from('dk_follows').insert({ follower: me.id, followee: id });
    if (what === 'unfollow') r = await sb.from('dk_follows').delete().eq('follower', me.id).eq('followee', id);
    if (what === 'buddy') r = await sb.from('dk_buddies').insert({ requester: me.id, addressee: id });
    if (what === 'accept') r = await sb.from('dk_buddies').update({ status: 'accepted' }).eq('requester', id).eq('addressee', me.id);
    if (what === 'unbuddy' || what === 'decline' || what === 'cancel') r = await sb.from('dk_buddies').delete().or('and(requester.eq.' + me.id + ',addressee.eq.' + id + '),and(requester.eq.' + id + ',addressee.eq.' + me.id + ')');
    if (r && r.error) { toast(errMsg(r.error)); return false; }
    toast({ follow: 'Following', unfollow: 'Unfollowed', buddy: 'Play buddy request sent', accept: 'You are now play buddies', unbuddy: 'Removed from play buddies', decline: 'Request declined', cancel: 'Request cancelled' }[what]);
    loadPeople(); return true;
  }
  async function openMember(id) {
    if (!id) return;
    if (me && id === me.id && member) { closeSheet(); showTab('me'); return; }
    const b = $('psBody'); b.onclick = null; b.onsubmit = null; viewPost = null; albumOf = null; b.innerHTML = '<div class="hf-empty">Loading…</div>'; sheet.classList.remove('hidden');
    const [{ data: m }, { data: st }, { data: rr }] = await Promise.all([
      sb.from('dk_members').select(MSEL).eq('id', id).maybeSingle(), sb.rpc('dk_people_stats', { p_member: id }),
      sb.from('dk_ratings').select('kind,rating,wins,losses,games').eq('member_id', id)]);
    if (!m) { b.innerHTML = '<div class="hf-empty">This player is not on DinkyKong anymore.</div>'; return; }
    const r = { D: null, S: null }; (rr || []).forEach((x) => { r[x.kind] = x; });
    const s = st || {};
    b.innerHTML = profileHtml(m, { mine: false, rel: s, counts: s }) + ratingsHtml(m, r);
    b.querySelectorAll('[data-r]').forEach((x) => x.onclick = async () => {
      if (x.dataset.r === 'unbuddy' && !confirm('Remove ' + m.name + ' from your play buddies?')) return;
      x.disabled = true; if (await relAct(id, x.dataset.r)) openMember(id); else x.disabled = false;
    });
  }
  let peopleTab = 'buddies';
  async function openPeople(tab) {
    if (!member) { needMember(); return; }
    peopleTab = tab || peopleTab;
    const b = $('psBody'); b.onclick = null; b.onsubmit = null; viewPost = null; albumOf = null; sheet.classList.remove('hidden');
    const tabs = [['buddies', 'Buddies'], ['req', 'Requests' + (ppl && ppl.requests ? ' (' + ppl.requests + ')' : '')], ['followers', 'Followers'], ['following', 'Following'], ['find', 'Find players']];
    b.innerHTML = '<h3 class="ps-h">People</h3><div class="rk-seg ps-tabs">' + tabs.map(([k, l]) => '<button type="button" data-t="' + k + '" class="' + (k === peopleTab ? 'on' : '') + '">' + l + '</button>').join('') + '</div>'
      + (peopleTab === 'find' ? '<form class="ps-find" id="psFind"><input id="psQ" maxlength="40" placeholder="Name or @username" autocomplete="off" autocapitalize="none"><button type="submit" class="hm-btn">Search</button></form>' : '')
      + '<ul class="ps-list" id="psList"><li class="hf-empty">Loading…</li></ul>';
    b.querySelectorAll('.ps-tabs button').forEach((x) => x.onclick = () => openPeople(x.dataset.t));
    const L = $('psList');
    const P = (alias, fk) => alias + ':dk_members!' + fk + '(id,name,handle,avatar_url)';
    if (peopleTab === 'buddies') {
      const { data } = await sb.from('dk_buddies').select('requester,addressee,' + P('r', 'dk_buddies_requester_fkey') + ',' + P('a', 'dk_buddies_addressee_fkey')).eq('status', 'accepted').or('requester.eq.' + me.id + ',addressee.eq.' + me.id).limit(200);
      L.innerHTML = (data || []).map((x) => prow(x.requester === me.id ? x.a : x.r)).join('') || '<li class="hf-empty">No play buddies yet. Open a player’s profile and tap “+ Play buddy”.</li>';
    } else if (peopleTab === 'req') {
      const [{ data }, { data: sent }] = await Promise.all([
        sb.from('dk_buddies').select('requester,' + P('m', 'dk_buddies_requester_fkey')).eq('addressee', me.id).eq('status', 'pending').order('created_at', { ascending: false }).limit(100),
        sb.from('dk_buddies').select('addressee,' + P('m', 'dk_buddies_addressee_fkey')).eq('requester', me.id).eq('status', 'pending').limit(100)]);
      L.innerHTML = (data || []).map((x) => prow(x.m, '<span class="ps-acts"><button type="button" class="hm-btn" data-a="accept" data-id="' + esc(x.requester) + '">Accept</button><button type="button" class="hm-btn ghost" data-a="decline" data-id="' + esc(x.requester) + '" aria-label="Decline">✕</button></span>')).join('')
        + (sent || []).map((x) => prow(x.m, '<span class="ps-acts"><small>Sent</small><button type="button" class="hm-btn ghost" data-a="cancel" data-id="' + esc(x.addressee) + '">Cancel</button></span>')).join('')
        || '<li class="hf-empty">No buddy requests.</li>';
    } else if (peopleTab === 'followers') {
      const { data } = await sb.from('dk_follows').select('follower,' + P('m', 'dk_follows_follower_fkey')).eq('followee', me.id).order('created_at', { ascending: false }).limit(200);
      L.innerHTML = (data || []).map((x) => prow(x.m)).join('') || '<li class="hf-empty">No followers yet.</li>';
    } else if (peopleTab === 'following') {
      const { data } = await sb.from('dk_follows').select('followee,' + P('m', 'dk_follows_followee_fkey')).eq('follower', me.id).order('created_at', { ascending: false }).limit(200);
      L.innerHTML = (data || []).map((x) => prow(x.m)).join('') || '<li class="hf-empty">You’re not following anyone yet.</li>';
    } else {
      const search = async (q) => {
        q = String(q || '').replace(/^@/, '').replace(/[%,()*.:]/g, ' ').trim();
        let qq = sb.from('dk_members').select('id,name,handle,avatar_url').neq('id', me.id).order('created_at', { ascending: false }).limit(30);
        if (q) qq = qq.or('name.ilike.*' + q + '*,handle.ilike.*' + q.toLowerCase() + '*');
        const { data } = await qq;
        L.innerHTML = (data || []).map((x) => prow(x)).join('') || '<li class="hf-empty">No players found.</li>';
      };
      $('psFind').onsubmit = (e) => { e.preventDefault(); search($('psQ').value); };
      search(''); setTimeout(() => { const q = $('psQ'); if (q) q.focus(); }, 50);
    }
    L.onclick = async (e) => {
      const a = e.target.closest('[data-a]'); if (a) { a.disabled = true; if (await relAct(a.dataset.id, a.dataset.a)) openPeople('req'); return; }
      const u = e.target.closest('[data-u]'); if (u) openMember(u.dataset.u);
    };
  }

  /* ---------- profile card (own + other players) ---------- */
  const IC = {
    scan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3M7 12h10"/></svg>',
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>',
    out: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
    ext: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 6.5 8.5-6.5"/></svg>'
  };
  const RECLUB_RE = /^https:\/\/([a-z0-9-]+\.)*reclub\.co(\/[^\s<>"]*)?$/i;
  function rateCell(label, val, sub, cls) { return '<div class="pf-rc"><small>' + label + '</small>' + (val ? '<b class="' + cls + '">' + val + '</b>' : '<b class="na">–</b>') + '<i>' + esc(sub) + '</i></div>'; }
  let duprCfg = null;
  function ratingsHtml(m, r, mine) {
    const dk = (x) => (x && x.games ? [x.rating, (x.rank ? '#' + x.rank + ' · ' : '') + x.wins + 'W ' + x.losses + 'L'] : [null, 'Unranked']);
    const d = dk(r && r.D), s = dk(r && r.S), du = !!m.dupr_id;
    const head = (logo, name, sub, tag) => '<div class="pf-rh"><img class="pf-rlogo" src="' + logo + '" alt="" width="30" height="30"><div class="pf-rt"><b>' + name + (tag || '') + '</b><small>' + sub + '</small></div></div>';
    return '<section class="pf-card pf-rates" aria-label="Ratings">'
      + '<div class="pf-rgrp">' + head('icons/dk-badge.webp', 'DinkyKong', 'Local ranking', '') + '<div class="pf-rrow">' + rateCell('Doubles', d[0], d[1], 'g') + rateCell('Singles', s[0], s[1], 'c') + '</div></div>'
      + '<div class="pf-rgrp">' + head('icons/dupr.webp', 'DUPR', du ? 'Official rating · ID ' + esc(m.dupr_id) : 'Official rating',
        mine && du ? '<button type="button" class="pf-dupr-x" data-dupr="unlink">Disconnect</button>' : mine && duprCfg && duprCfg.ready ? '' : du ? '' : '<em>Soon</em>')
      + (mine && !du && duprCfg && duprCfg.ready
        ? '<div class="pf-rrow pf-dupr-cta"><button type="button" class="pf-dupr-go" data-dupr="link" title="Log in with DUPR to show your official rating and send your ranked games to DUPR"><img src="icons/dupr.webp" alt="" width="18" height="18">Connect DUPR</button></div>'
        : '<div class="pf-rrow">' + rateCell('Doubles', m.dupr_doubles ? Number(m.dupr_doubles).toFixed(3) : null, du ? 'Verified' : 'Not linked', 'g') + rateCell('Singles', m.dupr_singles ? Number(m.dupr_singles).toFixed(3) : null, du ? 'Verified' : 'Not linked', 'c') + '</div>') + '</div></section>';
  }
  function featGrid(m, mine) {
    const f = (m.featured || []).slice(0, 4);
    const cells = [0, 1, 2, 3].map((i) => f[i] ? '<button type="button" class="pf-ft" data-fz="' + esc(f[i]) + '"><img src="' + esc(f[i]) + '" alt="Featured photo ' + (i + 1) + '" loading="lazy"></button>'
      : mine ? '<button type="button" class="pf-ft empty" data-album="' + esc(m.id) + '" aria-label="Choose a featured photo">＋</button>' : '<span class="pf-ft blank"></span>').join('');
    if (!f.length && !mine) return '<div class="pf-sec"><div class="pf-sh"><b>Photos</b><button type="button" class="pf-link" data-album="' + esc(m.id) + '">See album →</button></div></div>';
    return '<div class="pf-sec"><div class="pf-sh"><b>Featured</b><button type="button" class="pf-link" data-album="' + esc(m.id) + '">All photos →</button></div><div class="pf-feat">' + cells + '</div></div>';
  }
  // o: { mine, counts: {followers, following, buddies, requests}, posts, results, rel (dk_people_stats for others) }
  function profileHtml(m, o) {
    const c = o.counts || {}, rel = o.rel || {};
    const stat = (n, l, k) => '<button type="button" class="pf-st"' + (o.mine ? ' data-people="' + k + '"' : ' disabled') + '><b>' + (n == null ? '–' : n) + '</b><small>' + l + '</small></button>';
    let actions;
    if (o.mine) {
      actions = '<button type="button" class="pf-btn pri" id="hmScan">' + IC.scan + 'Scan QR</button>'
        + '<button type="button" class="pf-btn" data-sched="' + esc(m.id) + '">' + IC.cal + 'Schedule</button>'
        + '<button type="button" class="pf-ico" id="hmEdit" aria-label="Edit profile" title="Edit profile">' + IC.edit + '</button>'
        + '<button type="button" class="pf-ico" id="hmOut" aria-label="Sign out" title="Sign out">' + IC.out + '</button>';
    } else {
      const bud = rel.buddy === 'buddies' ? '<button type="button" class="pf-btn" data-r="unbuddy">✓ Buddies</button>'
        : rel.buddy === 'sent' ? '<button type="button" class="pf-btn" data-r="cancel">Requested</button>'
        : rel.buddy === 'received' ? '<button type="button" class="pf-btn pri" data-r="accept">Accept buddy</button>'
        : '<button type="button" class="pf-btn" data-r="buddy">+ Play buddy</button>';
      actions = (rel.i_follow ? '<button type="button" class="pf-btn" data-r="unfollow">✓ Following</button>' : '<button type="button" class="pf-btn pri" data-r="follow">Follow</button>')
        + bud + '<button type="button" class="pf-btn" data-sched="' + esc(m.id) + '">' + IC.cal + 'Schedule</button>'
        + (rel.buddy === 'received' ? '<button type="button" class="pf-ico" data-r="decline" aria-label="Decline buddy request" title="Decline">✕</button>' : '');
    }
    const meta = [m.home_court ? '<span class="pf-tag">' + IC.pin + esc(m.home_court) + '</span>' : '',
      m.reclub_url ? '<a class="pf-tag rc" href="' + esc(m.reclub_url) + '" target="_blank" rel="noopener nofollow">Reclub ' + IC.ext + '</a>' : '',
      !o.mine && rel.follows_me ? '<span class="pf-tag fy">Follows you</span>' : ''].join('');
    return '<section class="pf-card pf">'
      + '<div class="pf-cover">' + (m.cover_url ? '<img src="' + esc(m.cover_url) + '" alt="Cover photo">' : '') + '</div>'
      + '<div class="pf-body"><div class="pf-id">' + avatar(m, 'pf-av') + '<div class="pf-nm"><b>' + esc(m.name) + '</b><span>@' + esc(m.handle) + '</span></div></div>'
      + (meta ? '<div class="pf-tags">' + meta + '</div>' : '')
      + (o.mine && me && me.email ? '<div class="pf-mail" title="The Google account you are signed in with — only you see this">' + IC.mail + esc(me.email) + '</div>' : '')
      + (m.bio ? '<p class="pf-bio">' + esc(m.bio) + '</p>' : '')
      + '<div class="pf-stats">' + stat(c.followers, 'Followers', 'followers') + stat(c.following, 'Following', 'following') + stat(c.buddies, 'Buddies', c.requests ? 'req' : 'buddies')
      + (o.mine && c.requests ? '<span class="pf-req">' + c.requests + ' buddy request' + (c.requests > 1 ? 's' : '') + '</span>' : '') + '</div>'
      + featGrid(m, o.mine)
      + '<div class="pf-acts">' + actions + '</div>'
      + (o.mine && o.posts != null ? '<p class="pf-foot">' + o.posts + ' post' + (o.posts === 1 ? '' : 's') + ' · ' + o.results + ' result' + (o.results === 1 ? '' : 's') + ' shared</p>' : '')
      + '</div></section>';
  }

  /* ---------- play schedules (buddies only) ---------- */
  const fmtDay = (d) => d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const fmtTime = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const durTxt = (min) => (min % 60 ? (min / 60).toFixed(1).replace('.0', '') : min / 60) + ' h';
  function schedRow(x, mine) {
    const a = new Date(x.starts_at), z = new Date(a.getTime() + x.minutes * 60000), live = Date.now() >= a && Date.now() < z;
    return '<li class="sc-it' + (live ? ' live' : '') + '"><div class="sc-date"><b>' + a.toLocaleDateString([], { day: 'numeric' }) + '</b><small>' + a.toLocaleDateString([], { month: 'short' }) + '</small></div>'
      + '<div class="sc-info"><b>' + esc(x.place) + (x.court ? ' · Court ' + esc(x.court) : '') + '</b><span>' + (live ? '<em>Playing now</em> · ' : '') + a.toLocaleDateString([], { weekday: 'long' }) + ' · ' + fmtTime(a) + '–' + fmtTime(z) + ' (' + durTxt(x.minutes) + ')</span>' + (x.note ? '<small>' + esc(x.note) + '</small>' : '') + '</div>'
      + (mine ? '<button type="button" class="sc-del" data-sdel="' + x.id + '" aria-label="Delete this schedule">✕</button>' : '') + '</li>';
  }
  async function openSchedule(id) {
    if (!me) { needMember(); return; }
    const mine = !!(member && id === me.id);
    const b = $('psBody'); b.onclick = null; b.onsubmit = null; viewPost = null; albumOf = null; sheet.classList.remove('hidden');
    b.innerHTML = '<div class="hf-empty">Loading schedule…</div>';
    const [{ data: m }, { data: can }] = await Promise.all([sb.from('dk_members').select('id,name,handle,home_court').eq('id', id).maybeSingle(), sb.rpc('dk_can_see_schedule', { p_member: id })]);
    if (!m) { b.innerHTML = '<div class="hf-empty">Player not found.</div>'; return; }
    const head = '<div class="sc-head">' + IC.cal + '<div><h3 class="ps-h">' + (mine ? 'My schedule' : esc(m.name.split(' ')[0]) + '’s schedule') + '</h3><small>Shared with play buddies only</small></div></div>';
    if (!can) {
      b.innerHTML = head + '<div class="sc-lock"><b>Buddies only</b><p>' + esc(m.name) + ' shares where and when they play with play buddies. Send a buddy request — once accepted you’ll see their courts and times here and on your feed.</p><button type="button" class="pf-btn pri" data-r="buddy">+ Play buddy</button></div>';
      b.querySelector('[data-r]').onclick = async (e) => { e.target.disabled = true; if (await relAct(id, 'buddy')) b.querySelector('.sc-lock p').textContent = 'Request sent. You’ll see the schedule once ' + m.name.split(' ')[0] + ' accepts.'; };
      return;
    }
    const { data } = await sb.from('dk_schedules').select('id,place,court,starts_at,minutes,note').eq('member_id', id).gte('starts_at', new Date(Date.now() - 12 * 3600e3).toISOString()).order('starts_at').limit(40);
    const list = (data || []).filter((x) => new Date(x.starts_at).getTime() + x.minutes * 60000 > Date.now());
    const today = new Date(); const ds = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    b.innerHTML = head + '<ul class="sc-list">' + (list.map((x) => schedRow(x, mine)).join('') || '<li class="hf-empty">' + (mine ? 'No upcoming games yet. Add where you play next — your play buddies see it on their feed.' : 'No upcoming games posted.') + '</li>') + '</ul>'
      + (mine ? '<form class="sc-form" id="scForm"><b>Add a game</b>'
        + '<label class="sc-f wide"><span>Court location</span><input id="scPlace" maxlength="80" required placeholder="e.g. YEPJO Courts, Tanauan" value="' + esc(member.home_court || '') + '"></label>'
        + '<label class="sc-f"><span>Court no.</span><input id="scCourt" maxlength="20" placeholder="e.g. 2"></label>'
        + '<label class="sc-f"><span>Date</span><input id="scDate" type="date" required min="' + ds + '" value="' + ds + '"></label>'
        + '<label class="sc-f"><span>Start</span><input id="scTime" type="time" required value="18:00"></label>'
        + '<label class="sc-f"><span>Duration</span><select id="scDur"><option value="60">1 hour</option><option value="90">1.5 hours</option><option value="120" selected>2 hours</option><option value="180">3 hours</option><option value="240">4 hours</option></select></label>'
        + '<label class="sc-f wide"><span>Note (optional)</span><input id="scNote" maxlength="140" placeholder="e.g. Looking for 1 more for doubles"></label>'
        + '<button type="submit" class="pf-btn pri wide">Add to my schedule</button></form>' : '');
    if (!mine) return;
    b.onclick = async (e) => {
      const d = e.target.closest('[data-sdel]'); if (!d) return;
      if (!confirm('Delete this game from your schedule?')) return;
      const { error } = await sb.from('dk_schedules').delete().eq('id', Number(d.dataset.sdel));
      if (error) toast(errMsg(error)); else { openSchedule(id); loadSched(); }
    };
    $('scForm').onsubmit = async (e) => {
      e.preventDefault();
      const starts = new Date($('scDate').value + 'T' + $('scTime').value);
      if (isNaN(starts)) { toast('Pick a date and time'); return; }
      const row = { place: $('scPlace').value.trim(), court: $('scCourt').value.trim() || null, starts_at: starts.toISOString(), minutes: Number($('scDur').value), note: $('scNote').value.trim() || null };
      const { error } = await sb.from('dk_schedules').insert(row);
      if (error) { toast(/BAD_DATE/.test(error.message) ? 'Pick a date within the next 4 months' : errMsg(error)); return; }
      toast('Added — your play buddies can see it'); openSchedule(id); loadSched();
    };
  }
  // pinned strip at the top of the feed: the next game of each play buddy (and mine)
  let sched = null;
  async function loadSched() {
    if (!member) { sched = null; return; }
    const { data } = await sb.from('dk_schedules').select('id,place,court,starts_at,minutes,note,member_id,m:dk_members(id,name,handle,avatar_url)').gte('starts_at', new Date(Date.now() - 12 * 3600e3).toISOString()).order('starts_at').limit(60);
    const seen = new Set(); sched = [];
    (data || []).forEach((x) => { if (new Date(x.starts_at).getTime() + x.minutes * 60000 <= Date.now() || seen.has(x.member_id) || !x.m) return; seen.add(x.member_id); sched.push(x); });
    if (filter === 'all' || filter === 'following') render();
  }
  function schedStripHtml() {
    if (!member || !(filter === 'all' || filter === 'following') || page !== 1) return '';
    const items = (sched || []).slice(0, 12);
    return '<section class="sc-pin" aria-label="Play buddies’ schedules"><div class="sc-pin-h"><b>' + IC.cal + 'Buddies’ schedules</b><small>Pinned · buddies only</small><button type="button" class="pf-link" data-sched="' + esc(me.id) + '">+ My schedule</button></div>'
      + (items.length ? '<div class="sc-strip">' + items.map((x) => { const a = new Date(x.starts_at), z = new Date(a.getTime() + x.minutes * 60000), live = Date.now() >= a; const isMe = x.member_id === me.id;
        return '<button type="button" class="sc-card' + (live ? ' live' : '') + '" data-sched="' + esc(x.member_id) + '">' + avatar(x.m, 'hf-av sm') + '<span class="sc-c"><b>' + (isMe ? 'You' : esc(x.m.name.split(' ')[0])) + '</b><span>' + esc(x.place) + (x.court ? ' · Ct ' + esc(x.court) : '') + '</span><small>' + (live ? '<em>Playing now</em>' : fmtDay(a)) + ' · ' + fmtTime(a) + '–' + fmtTime(z) + '</small></span></button>'; }).join('') + '</div>'
        : '<p class="sc-none">No upcoming games from your play buddies yet. Add yours so buddies know where to find you.</p>')
      + '</section>';
  }

  /* ---------- Reclub open play post ---------- */
  function reclubHtml(meta) {
    let host = ''; try { host = new URL(meta.url).hostname.replace(/^www\./, ''); } catch (e) {}
    return '<a class="rc-card" href="' + esc(meta.url) + '" target="_blank" rel="noopener nofollow ugc"><span class="rc-badge">RECLUB · OPEN PLAY</span><b>' + esc(meta.title || 'Open play') + '</b>'
      + (meta.when || meta.where ? '<span class="rc-meta">' + [meta.when ? IC.cal + esc(meta.when) : '', meta.where ? IC.pin + esc(meta.where) : ''].filter(Boolean).join('<i></i>') + '</span>' : '')
      + '<span class="rc-go">Join on ' + esc(host || 'reclub.co') + ' ' + IC.ext + '</span></a>';
  }
  function openReclubForm() {
    if (!member) { needMember(); return; }
    const b = $('psBody'); b.onclick = null; b.onsubmit = null; viewPost = null; albumOf = null; sheet.classList.remove('hidden');
    b.innerHTML = '<form class="sc-form rc-form" id="rcForm"><h3 class="ps-h">Post a Reclub open play</h3><small class="rc-hint">Paste the link of your open play on Reclub. Players tap it to join there.</small>'
      + '<label class="sc-f wide"><span>Reclub link</span><input id="rcUrl" type="url" required maxlength="300" placeholder="https://reclub.co/…" autocomplete="off"></label>'
      + '<label class="sc-f wide"><span>Title</span><input id="rcTitle" maxlength="80" placeholder="e.g. Saturday Morning Open Play"></label>'
      + '<label class="sc-f"><span>When</span><input id="rcWhen" maxlength="60" placeholder="Sat, Dec 6 · 7–10 AM"></label>'
      + '<label class="sc-f"><span>Where</span><input id="rcWhere" maxlength="80" placeholder="YEPJO Courts, Tanauan" value="' + esc(member.home_court || '') + '"></label>'
      + '<label class="sc-f wide"><span>Caption (optional)</span><textarea id="rcBody" maxlength="1000" rows="2" placeholder="Levels, slots left, fees…"></textarea></label>'
      + '<button type="submit" class="pf-btn pri wide">Post to the community</button></form>';
    $('rcForm').onsubmit = async (e) => {
      e.preventDefault();
      const url = $('rcUrl').value.trim();
      if (!RECLUB_RE.test(url)) { toast('Use a reclub.co link (https://reclub.co/…)'); return; }
      const meta = { url, title: $('rcTitle').value.trim().slice(0, 80), when: $('rcWhen').value.trim().slice(0, 60), where: $('rcWhere').value.trim().slice(0, 80) };
      const { error } = await sb.from('dk_posts').insert({ author: me.id, kind: 'reclub', body: $('rcBody').value.trim(), meta });
      if (error) { toast(errMsg(error)); return; }
      closeSheet(); toast('Reclub open play posted'); load(true); loadMe();
    };
  }

  /* ---------- reactions open on hover (mouse); tap still works on phones ---------- */
  if (window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches) {
    let hideT = 0;
    document.addEventListener('mouseover', (e) => {
      const rx = e.target.closest && e.target.closest('.rx'); if (!rx || !member) return;
      clearTimeout(hideT);
      const pick = rx.querySelector('.rx-pick'); if (!pick || !pick.classList.contains('hidden')) return;
      document.querySelectorAll('.rx-pick').forEach((x) => x.classList.add('hidden')); pick.classList.remove('hidden');
    });
    document.addEventListener('mouseout', (e) => {
      const rx = e.target.closest && e.target.closest('.rx'); if (!rx) return;
      if (e.relatedTarget && rx.contains(e.relatedTarget)) return;
      clearTimeout(hideT); hideT = setTimeout(() => { const p = rx.querySelector('.rx-pick'); if (p) p.classList.add('hidden'); }, 350);
    });
  }
  home.addEventListener('click', (e) => {
    const s = e.target.closest('[data-sched]'); if (s) { openSchedule(s.dataset.sched); return; }
    const pp = e.target.closest('[data-people]'); if (pp) { openPeople(pp.dataset.people); return; }
    if (e.target.closest('#hfReclub')) openReclubForm();
  });

  /* ---------- photo album + 4 featured photos ----------
     Every photo a member posts stays in their album (with caption, reactions and comments) even after it leaves
     the 10-page feed. Members pick up to 4 album photos to feature on their profile, and can delete any of their posts. */
  let album = [], albumOf = null, viewPost = null;
  const storagePath = (url) => { const i = String(url || '').indexOf('/' + BUCKET + '/'); return i < 0 ? null : decodeURIComponent(url.slice(i + BUCKET.length + 2).split('?')[0]); };
  function featHtml(m, mine) {
    const f = (m.featured || []).slice(0, 4);
    return '<div class="hm-feat">' + f.map((u) => '<button type="button" class="hm-ft" data-fz="' + esc(u) + '"><img src="' + esc(u) + '" alt="Featured photo" loading="lazy"></button>').join('')
      + (mine && f.length < 4 ? '<button type="button" class="hm-ft add" data-album="' + esc(m.id) + '" title="Pick featured photos from your album">＋<small>Feature</small></button>' : '')
      + '<button type="button" class="hm-ft all" data-album="' + esc(m.id) + '">Photos<small>album →</small></button></div>';
  }
  async function openAlbum(id) {
    const mine = !!(me && id === me.id);
    albumOf = id; viewPost = null;
    const b = $('psBody'); sheet.classList.remove('hidden');
    b.innerHTML = '<div class="hf-empty">Loading photos…</div>';
    const [{ data }, { data: m }] = await Promise.all([
      sb.from('dk_posts').select(SEL).eq('author', id).not('photo_url', 'is', null).order('created_at', { ascending: false }).limit(120),
      sb.from('dk_members').select('id,name,handle,featured').eq('id', id).maybeSingle()]);
    if (albumOf !== id) return;
    album = data || [];
    const feat = new Set((m && m.featured) || []);
    b.innerHTML = '<div class="al-head"><h3 class="ps-h">' + (mine ? 'My photos' : esc(m ? m.name.split(' ')[0] + '’s photos' : 'Photos')) + '</h3><small>' + album.length + ' photo' + (album.length === 1 ? '' : 's') + (mine ? ' · ★ feature up to 4 on your profile' : '') + '</small></div>'
      + (album.length ? '<div class="al-grid">' + album.map((p) => '<div class="al-it"><button type="button" class="al-open" data-open="' + p.id + '"><img src="' + esc(p.photo_url) + '" alt="' + esc(p.body || 'Photo') + '" loading="lazy">' + ((p.reacts || []).length || (p.comments && p.comments[0] && p.comments[0].count) ? '<small>' + ((p.reacts || []).length ? '♡ ' + p.reacts.length : '') + (p.comments && p.comments[0] && p.comments[0].count ? ' 💬 ' + p.comments[0].count : '') + '</small>' : '') + '</button>'
        + (mine ? '<button type="button" class="al-star' + (feat.has(p.photo_url) ? ' on' : '') + '" data-feat="' + p.id + '" aria-label="' + (feat.has(p.photo_url) ? 'Remove from featured' : 'Feature on profile') + '">★</button><button type="button" class="al-del" data-adel="' + p.id + '" aria-label="Delete photo">🗑</button>' : '') + '</div>').join('') + '</div>'
        : '<div class="hf-empty">' + (mine ? 'No photos yet. Post a photo in the community and it lands here.' : 'No photos yet.') + '</div>');
    b.onclick = async (e) => {
      const x = e.target.closest('button'); if (!x) return;
      if (x.dataset.open) { showPost(Number(x.dataset.open)); return; }
      if (x.dataset.feat) { await toggleFeature(Number(x.dataset.feat)); return; }
      if (x.dataset.adel) { if (await deletePost(Number(x.dataset.adel))) openAlbum(id); }
    };
    b.onsubmit = null;
  }
  function showPost(id) {
    const p = album.find((x) => x.id === id) || posts.find((x) => x.id === id); if (!p) return;
    viewPost = id;
    const b = $('psBody'); sheet.classList.remove('hidden');
    b.innerHTML = (albumOf ? '<button type="button" class="al-back" data-back="1">← All photos</button>' : '') + '<div class="al-post">' + postHtml(p) + '</div>';
    b.onclick = (e) => { if (e.target.closest('[data-back]')) { viewPost = null; openAlbum(albumOf); return; } postClick(e); };
    b.onsubmit = postSubmit;
    if (openComments.has(id)) loadComments(id);
  }
  async function toggleFeature(postId) {
    const p = album.find((x) => x.id === postId); if (!p || !member) return;
    let f = (member.featured || []).slice();
    if (f.indexOf(p.photo_url) >= 0) f = f.filter((u) => u !== p.photo_url);
    else { if (f.length >= 4) { toast('Up to 4 featured photos — remove one first'); return; } f.push(p.photo_url); }
    const { data, error } = await sb.from('dk_members').update({ featured: f }).eq('id', me.id).select().single();
    if (error) { toast(errMsg(error)); return; }
    member = data; renderMe(); toast(f.indexOf(p.photo_url) >= 0 ? 'Featured on your profile' : 'Removed from featured'); openAlbum(me.id);
  }
  async function deletePost(id) {
    const p = findPost(id);
    if (!confirm(p && p.photo_url ? 'Delete this post and its photo? Reactions and comments go too.' : 'Delete this post?')) return false;
    const { error } = await sb.rpc('dk_delete_post', { p_id: id });
    if (error) { toast(errMsg(error)); return false; }
    if (p && p.photo_url && me && p.author && p.author.id === me.id) {
      const path = storagePath(p.photo_url); if (path) sb.storage.from(BUCKET).remove([path]).catch(() => {});
      if (member && (member.featured || []).indexOf(p.photo_url) >= 0) {
        const { data } = await sb.from('dk_members').update({ featured: member.featured.filter((u) => u !== p.photo_url) }).eq('id', me.id).select().single();
        if (data) member = data;
      }
    }
    posts = posts.filter((x) => x.id !== id); album = album.filter((x) => x.id !== id);
    if (viewPost === id) { viewPost = null; if (albumOf) openAlbum(albumOf); else closeSheet(); }
    render(); renderMe(); loadMe(); toast('Deleted');
    return true;
  }
  /* ---------- DUPR: connect only through DUPR's own login (no typed IDs) ---------- */
  async function duprConfig() {
    if (duprCfg) return duprCfg;
    try { const { data } = await sb.functions.invoke('dupr', { body: { action: 'config' } }); duprCfg = data || { ready: false }; } catch (e) { duprCfg = { ready: false }; }
    return duprCfg;
  }
  let duprListen = null;
  function duprConnect() {
    if (!duprCfg || !duprCfg.ready || !duprCfg.loginUrl) { toast('DUPR connection opens soon'); return; }
    const b = $('psBody'); b.onclick = null; b.onsubmit = null; viewPost = null; albumOf = null; sheet.classList.remove('hidden');
    b.innerHTML = '<div class="dp-login"><div class="dp-h"><img src="icons/dupr.webp" alt="" width="28" height="28"><div><b>Connect DUPR</b><small>Log in with your DUPR account and allow DinkyKong to see your DUPR ID and ratings.</small></div></div>'
      + '<iframe src="' + esc(duprCfg.loginUrl) + '" title="DUPR login" allow="payment" class="dp-frame"></iframe>'
      + '<p class="dp-fine">No DUPR account yet? <a href="https://dashboard.dupr.com/signup" target="_blank" rel="noopener">Sign up free at DUPR</a>, then come back.</p></div>';
    if (duprListen) window.removeEventListener('message', duprListen);
    duprListen = async (ev) => {
      if (!/(^|\.)dupr\.(gg|com)$/.test(new URL(ev.origin).hostname)) return;
      let d = ev.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { return; } }
      if (!d || !d.userToken) return;
      window.removeEventListener('message', duprListen); duprListen = null;
      b.innerHTML = '<div class="dp-login"><div class="dp-wait">Connecting your DUPR account…</div></div>';
      try {
        const { data, error } = await sb.functions.invoke('dupr', { body: { action: 'link', userToken: d.userToken, refreshToken: d.refreshToken || '' } });
        if (error || !data || !data.ok) throw new Error((data && data.error) || 'DUPR could not confirm your account');
        closeSheet(); toast('DUPR connected ✓ ' + data.duprId + (data.basic === false ? ' · your DUPR account is restricted' : ''));
        await loadMe(); renderMe();
      } catch (x) { b.innerHTML = '<div class="dp-login"><div class="dp-wait bad">' + esc(x.message) + '</div><button type="button" class="hm-btn" data-dupr="link">Try again</button></div>'; }
    };
    window.addEventListener('message', duprListen);
  }
  async function duprUnlink() {
    if (!confirm('Disconnect your DUPR account from DinkyKong?\n\nYour DUPR rating will no longer show here, and new ranked games will not be sent to DUPR.')) return;
    try { const { data, error } = await sb.functions.invoke('dupr', { body: { action: 'unlink' } }); if (error || !data || !data.ok) throw new Error('x'); toast('DUPR disconnected'); await loadMe(); renderMe(); }
    catch (e) { toast('Could not disconnect — try again'); }
  }
  document.addEventListener('click', (e) => { const x = e.target.closest('[data-dupr]'); if (!x) return; if (x.dataset.dupr === 'link') duprConnect(); else duprUnlink(); });

  // featured thumbnails + album buttons anywhere in the home
  home.addEventListener('click', (e) => {
    const x = e.target.closest('[data-fz],[data-album]'); if (!x) return;
    if (x.dataset.fz) { zoom(x.dataset.fz); return; }
    if (x.dataset.album) openAlbum(x.dataset.album);
  });

  /* ---------- search a friend ---------- */
  (function () {
    const inp = $('hfFind'), box = $('hfFindRes'); let t = 0, seq = 0;
    const close = () => box.classList.add('hidden');
    async function run(q) {
      q = String(q || '').replace(/^@/, '').replace(/[%,()*.:]/g, ' ').trim();
      if (q.length < 2) { close(); return; }
      const my = ++seq;
      let qq = sb.from('dk_members').select('id,name,handle,avatar_url,home_court').or('name.ilike.*' + q + '*,handle.ilike.*' + q.toLowerCase() + '*').order('name').limit(8);
      const { data } = await qq;
      if (my !== seq) return;
      const list = (data || []);
      box.innerHTML = list.length ? list.map((m) => '<button type="button" class="hf-sr" data-u="' + esc(m.id) + '" role="option">' + avatar(m, 'hf-av sm') + '<span><b>' + esc(m.name) + (me && m.id === me.id ? ' <em>you</em>' : '') + '</b><small>@' + esc(m.handle) + (m.home_court ? ' · ' + esc(m.home_court) : '') + '</small></span></button>').join('')
        : '<div class="hf-sr none">No players found for “' + esc(q) + '”</div>';
      box.classList.remove('hidden');
    }
    inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { if (sb) run(inp.value); }, 250); });
    inp.addEventListener('focus', () => { if (inp.value.trim().length >= 2 && sb) run(inp.value); });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { inp.value = ''; close(); inp.blur(); }
      if (e.key === 'Enter') { const f = box.querySelector('[data-u]'); if (f) { e.preventDefault(); f.click(); } }
      e.stopPropagation();
    });
    box.addEventListener('click', (e) => { const b = e.target.closest('[data-u]'); if (!b) return; close(); inp.value = ''; openMember(b.dataset.u); });
    document.addEventListener('click', (e) => { if (!e.target.closest('#hfSearch')) close(); });
  })();

  /* ---------- featured courts (more than 3, any screen) and, on phones, buddies' schedules drift slowly to the left ---------- */
  (function () {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const SPEED = 18;   // px per second
    const st = new WeakMap();
    const touch = (el) => { const s = st.get(el) || {}; s.hold = performance.now() + 4000; st.set(el, s); };
    ['pointerdown', 'touchstart', 'wheel', 'mouseenter', 'focusin'].forEach((ev) => home.addEventListener(ev, (e) => {
      const el = e.target.closest && e.target.closest('.hf-courts, .sc-strip'); if (el) touch(el);
    }, { passive: true, capture: true }));
    let last = performance.now();
    function frame(now) {
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (!document.hidden && !home.classList.contains('hidden')) {
        const phone = matchMedia('(max-width: 760px)').matches;
        document.querySelectorAll(phone ? '.hf-courts, .sc-strip' : '.hf-courts.many').forEach((el) => {
          const max = el.scrollWidth - el.clientWidth; if (max < 8 || !el.offsetParent) return;
          const s = st.get(el) || { pos: el.scrollLeft, hold: now + 1500 }; st.set(el, s);
          if (now < s.hold) { s.pos = el.scrollLeft; return; }
          if (s.back) { if (el.scrollLeft <= 1) { s.back = false; s.pos = 0; s.hold = now + 1800; } return; }
          s.pos = Math.max(s.pos, el.scrollLeft) + SPEED * dt;
          if (s.pos >= max) { el.scrollLeft = max; s.hold = now + 2200; s.back = true; setTimeout(() => el.scrollTo({ left: 0, behavior: 'smooth' }), 2000); return; }
          el.scrollLeft = s.pos;
        });
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  })();

  /* ---------- boot ---------- */
  async function whoAmI() {
    me = PBAuth.user || null; admin = !!(PBAuth.profile && PBAuth.profile.is_admin);
    member = null; ratings = null; ppl = null;
    if (me) { const { data } = await sb.from('dk_members').select('*').eq('id', me.id).maybeSingle(); member = data || null; }
    renderMe(); if (member) { loadMe(); loadSched(); if (getPending()) act(getPending()); } else sched = null;
  }
  (async () => {
    try { await PBAuth.init(); } catch (e) { $('hfList').innerHTML = '<div class="hf-empty">The community needs an internet connection.</div>'; return; }
    sb = PBAuth.client; if (!sb) return;
    duprConfig().then((c) => { if (c && c.ready && member) renderMe(); });
    await whoAmI();
    loadCourts(); load(true);
    let was = me && me.id;
    PBAuth.onChange(async () => { const now = PBAuth.user && PBAuth.user.id; admin = !!(PBAuth.profile && PBAuth.profile.is_admin); if (now !== was) { was = now; await whoAmI(); loadCourts(); load(true); } else { renderMe(); } });
    const q = new URLSearchParams(location.search);
    if (q.get('home') === 'me') showTab('me');
    const code = PBRank.parse(location.href);
    if (code && (code.join || code.host)) {
      try { const u = new URL(location.href); u.searchParams.delete('join'); u.searchParams.delete('host'); history.replaceState(null, '', u.pathname + u.search + u.hash); } catch (e) {}
      showTab('me'); act(code);
    }
    if (q.get('post')) { filter = 'all'; showTab('feed'); }
    // keep the feed fresh while the home is open
    setInterval(() => { if (!home.classList.contains('hidden') && !document.hidden && !loading && !$('hfText').value && !document.activeElement.closest('.hf-cform') && !document.querySelector('.rx-pick:not(.hidden)')) load(false); }, 90000);
  })();
})();
