/* DinkyKong local ranking + QR join.
 * Sessions (open play on a laptop, or a scoreboard match run from a phone) get a 6-letter code. Members scan its QR
 * with the scanner in their profile (or any phone camera → dinkykong.pro/?join=CODE) to check in. Results of games
 * between checked-in members move their DinkyKong rating (Elo, separate for singles and doubles). Guests typed in by
 * the host play normally but get no record. */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const BASE = (location.origin && /^https?:/.test(location.origin) ? location.origin : 'https://dinkykong.pro') + '/';
  async function sb() {
    if (!window.PBAuth || !PBAuth.enabled) throw new Error('OFFLINE');
    await PBAuth.init();
    if (!PBAuth.client) throw new Error('OFFLINE');
    return PBAuth.client;
  }
  async function rpc(fn, args) {
    const c = await sb();
    const { data, error } = await c.rpc(fn, args || {});
    if (error) { const e = new Error(error.message || 'ERROR'); e.code = (String(error.message || '').match(/[A-Z_]{4,}/) || ['ERROR'])[0]; throw e; }
    return data;
  }
  const secret = () => { const a = new Uint8Array(24); crypto.getRandomValues(a); return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join(''); };
  const ERR = {
    NOT_SIGNED_IN: 'Sign in first', NOT_MEMBER: 'Create your DinkyKong player profile first', NO_SESSION: 'That code has ended or is not valid',
    SESSION_DONE: 'That session has ended', HAS_HOST: 'This session already has a host', FULL: 'This session is full', NOT_HOST: 'Only the host can do that',
    NO_HOST: 'No host yet', SLOT_TAKEN: 'Another player already took that spot', BAD_SLOT: 'That spot is not in this game', CONSENT_REQUIRED: 'Please agree to ranked recording to join', RATE_LIMIT: 'Too many sessions right now — try again in a minute', OFFLINE: 'No internet connection', NAME_REQUIRED: 'Type your name first', BAD_AVATAR: 'Pick an avatar', MEMBERS_ONLY: 'This game is for DinkyKong members — sign in to join'
  };
  const msg = (e) => ERR[e && e.code] || ERR[e && e.message] || 'Something went wrong — check the internet connection';

  /* ---------- QR ---------- */
  async function qrSvg(text, cell) {
    if (typeof qrcode === 'undefined') await PBCommon.loadScript(PBCommon.LIBS.qr).catch(() => {});
    if (typeof qrcode === 'undefined') return '';
    const q = qrcode(0, 'M'); q.addData(text); q.make();
    return q.createSvgTag({ cellSize: cell || 5, margin: 2, scalable: true });
  }

  /* ---------- camera scanner ---------- */
  let ov = null, stream = null, raf = 0;
  function stopScan() {
    cancelAnimationFrame(raf); raf = 0;
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    if (ov) { ov.remove(); ov = null; }
  }
  async function scan(onText, opts) {
    opts = opts || {};
    stopScan();
    ov = document.createElement('div'); ov.className = 'rk-scan';
    ov.innerHTML = '<div class="rk-scan-box"><div class="rk-scan-top"><b>' + esc(opts.title || 'Scan a DinkyKong QR') + '</b><button type="button" class="rk-x" aria-label="Close">✕</button></div>'
      + '<div class="rk-cam"><video playsinline muted></video><i></i></div><p class="rk-scan-msg">' + esc(opts.hint || 'Point your camera at the QR on the laptop, TV or phone.') + '</p>'
      + '<form class="rk-code"><input maxlength="6" placeholder="or type the code" autocapitalize="characters" autocomplete="off"><button type="submit">Join</button></form></div>';
    document.body.appendChild(ov);
    const close = () => stopScan();
    ov.querySelector('.rk-x').onclick = close;
    ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
    ov.querySelector('.rk-code').onsubmit = (e) => { e.preventDefault(); const v = e.target.querySelector('input').value.trim().toUpperCase(); if (/^[A-Z0-9]{6}$/.test(v)) { close(); onText(BASE + '?join=' + v); } };
    const video = ov.querySelector('video'), m = ov.querySelector('.rk-scan-msg');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    } catch (e) { m.textContent = 'Camera not available. Type the 6-letter code instead.'; return; }
    if (!ov) { stopScan(); return; }
    video.srcObject = stream; await video.play().catch(() => {});
    let det = null;
    if ('BarcodeDetector' in window) { try { det = new BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { det = null; } }
    if (!det && typeof jsQR === 'undefined') await PBCommon.loadScript(PBCommon.LIBS.jsqr).catch(() => {});
    const cv = document.createElement('canvas'), ctx = cv.getContext('2d', { willReadFrequently: true });
    let busy = false;
    const loop = async () => {
      if (!ov) return;
      if (!busy && video.readyState >= 2) {
        busy = true;
        try {
          let text = null;
          if (det) { const r = await det.detect(video); if (r && r[0]) text = r[0].rawValue; }
          else if (typeof jsQR !== 'undefined') {
            const w = video.videoWidth, h = video.videoHeight, s = Math.min(1, 640 / Math.max(w, h));
            cv.width = Math.round(w * s); cv.height = Math.round(h * s); ctx.drawImage(video, 0, 0, cv.width, cv.height);
            const img = ctx.getImageData(0, 0, cv.width, cv.height), r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
            if (r) text = r.data;
          }
          if (text) { if (navigator.vibrate) navigator.vibrate(30); stopScan(); onText(text); return; }
        } catch (e) {}
        busy = false;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
  }
  // what a scanned text means: { join }, { host }, { url } (scoreboard remote) or null
  function parse(text) {
    text = String(text || '').trim();
    if (/^[A-Z0-9]{6}$/i.test(text)) return { join: text.toUpperCase() };
    let u; try { u = new URL(text, BASE); } catch (e) { return null; }
    const ours = /(^|\.)dinkykong\.pro$/i.test(u.hostname) || u.origin === location.origin;
    if (!ours) return null;
    const j = u.searchParams.get('join'), h = u.searchParams.get('host');
    if (j && /^[A-Z0-9]{6}$/i.test(j)) { const sl = +u.searchParams.get('slot'); return sl >= 1 && sl <= 4 ? { join: j.toUpperCase(), slot: sl } : { join: j.toUpperCase() }; }
    if (h && /^[A-Z0-9]{6}$/i.test(h)) return { host: h.toUpperCase() };
    if (/remote\.html$/i.test(u.pathname)) return { url: u.href };
    return null;
  }

  window.PBRank = {
    esc, msg, secret, qrSvg, scan, stopScan, parse,
    joinUrl: (code) => BASE + '?join=' + code,
    hostUrl: (code) => BASE + '?host=' + code,
    create: (kind, name, mode, sec) => rpc('dk_op_create', { p_kind: kind, p_name: name || '', p_mode: mode === 'S' ? 'S' : 'D', p_secret: sec || null }),
    rename: (id, sec, name, mode) => rpc('dk_op_rename', { p_id: id, p_secret: sec || null, p_name: name || '', p_mode: mode === 'S' ? 'S' : 'D' }),
    peek: (code) => rpc('dk_op_peek', { p_code: code }),
    join: (code, slot, agree) => rpc('dk_op_join', { p_code: code, p_slot: slot || null, p_agree: !!agree }),
    unslot: (id, sec, slot) => rpc('dk_op_unslot', { p_id: id, p_secret: sec || null, p_slot: slot }),
    leave: (code) => rpc('dk_op_leave', { p_code: code }),
    claim: (code) => rpc('dk_op_claim', { p_code: code }),
    state: (id, sec) => rpc('dk_op_state', { p_id: id, p_secret: sec || null }),
    remove: (id, sec, member) => rpc('dk_op_remove', { p_id: id, p_secret: sec || null, p_member: member }),
    record: (id, sec, ext, kind, a, b, winner, sa, sb, games, scoring) => rpc('dk_op_record', { p_id: id, p_secret: sec || null, p_ext: String(ext), p_kind: kind === 'S' ? 'S' : 'D', p_a: a || [], p_b: b || [], p_winner: winner, p_sa: sa == null || sa === '' ? null : +sa, p_sb: sb == null || sb === '' ? null : +sb, p_games: Array.isArray(games) && games.length ? games : null, p_scoring: scoring || null }),
    unrecord: (id, sec, ext) => rpc('dk_op_unrecord', { p_id: id, p_secret: sec || null, p_ext: String(ext) }),
    end: (id, sec) => rpc('dk_op_end', { p_id: id, p_secret: sec || null }),
    // quick join without a DinkyKong account: a name + one of the 6 DK avatars (per-device token)
    guestToken: () => { try { let t = localStorage.getItem('dk.op.gtok'); if (!t) { t = secret(); localStorage.setItem('dk.op.gtok', t); } return t; } catch (e) { return secret(); } },
    guestJoin: (code, name, av, pic) => rpc('dk_op_guest_join', { p_code: code, p_name: name, p_av: av, p_token: window.PBRank.guestToken(), p_pic: pic || null }),
    guestLeave: (code) => rpc('dk_op_guest_leave', { p_code: code, p_token: window.PBRank.guestToken() }),
    AVATARS: Array.from({ length: 15 }, (_, i) => '/icons/av/av' + (i + 1) + '.webp'),
    rankOf: (member, kind) => rpc('dk_rank_of', { p_member: member, p_kind: kind })
  };
})();
