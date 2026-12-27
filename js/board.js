/* DinkyKong Open Play — live court board for a TV (board.html?c=CODE).
 * Follows the organizer's Open Play screen through Supabase (dk_op_boards), calls each new game out loud in English. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const P = new URLSearchParams(location.search);
  let code = (P.get('c') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  let sb = null, B = null, seen = {}, first = true, voiceOn = false, ch = null;
  const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const nm = (p) => p.n;
  const av = (p, c) => p && p.a ? '<img class="tb-av' + (c ? ' ' + c : '') + '" src="' + esc(p.a) + '" alt="" onerror="this.remove()">' : '';
  const side = (arr) => arr.map((p) => '<span>' + av(p) + esc(nm(p)) + '</span>').join('');
  const faces = (arr) => '<i class="tb-fs">' + arr.map((p) => av(p)).join('') + '</i>';
  const sayName = (n) => String(n || '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

  function speak(t) {
    try { if (!voiceOn || !('speechSynthesis' in window)) return; const u = new SpeechSynthesisUtterance(t); u.lang = 'en-US'; u.rate = 0.82; u.volume = 1;
      const vs = speechSynthesis.getVoices().filter((x) => /^en/i.test(x.lang)), v = vs.find((x) => /natural|neural/i.test(x.name) && /aria|jenny|ava|emma|michelle|sonia|libby/i.test(x.name)) || vs.find((x) => /google (us|uk) english/i.test(x.name) && !/\bmale\b/i.test(x.name)) || vs.find((x) => /female|samantha|zira/i.test(x.name)) || vs[0]; if (v) u.voice = v;
      speechSynthesis.speak(u); } catch (e) {}
  }
  // air horn before each new game is called (falls back to the two-tone chime if the clip can't play)
  const horn = new Audio("/sounds/airhorn.webm"); horn.preload = "auto"; horn.volume = .6;
  // The air horn goes through the same audio engine as the voice (which works on tablets) once the page has been tapped.
  let hornBuf = null;
  function loadHornBuf() {
    if (hornBuf) return;
    try {
      const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
      const a = chime.ctx || (chime.ctx = new A());
      fetch('/sounds/airhorn.webm').then((r) => { if (!r.ok) throw 0; return r.arrayBuffer(); })
        .then((b) => new Promise((res, rej) => a.decodeAudioData(b, res, rej))).then((b) => { hornBuf = b; }).catch(() => {});
    } catch (e) {}
  }
  function chime() {
    try {
      const a = chime.ctx;
      if (hornBuf && a) {
        if (a.state !== 'running') a.resume().catch(() => {});
        const src = a.createBufferSource(), g = a.createGain(); src.buffer = hornBuf; g.gain.value = .6;
        src.connect(g).connect(a.destination); src.start(); return;
      }
    } catch (e) {}
    try { horn.currentTime = 0; const p = horn.play(); if (p && p.catch) p.catch(() => ding()); return; } catch (e) {}
    ding();
  }
  function ding() {
    try { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; const a = chime.ctx || (chime.ctx = new A()); const t = a.currentTime;
      [660, 880].forEach((f, i) => { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = f; o.type = 'sine'; g.gain.setValueAtTime(0.0001, t + i * 0.18); g.gain.exponentialRampToValueAtTime(0.25, t + i * 0.18 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.5); o.connect(g).connect(a.destination); o.start(t + i * 0.18); o.stop(t + i * 0.18 + 0.55); });
    } catch (e) {}
  }

  const OBS = P.get('obs') === '1';
  if (OBS) { document.body.classList.add('obs'); $('tbGate').classList.add('hidden'); }
  (async () => {
    try { await PBAuth.init(); } catch (e) { $('tbGateS').textContent = 'This board needs an internet connection.'; return; }
    sb = PBAuth.client;
    if (!code) { $('tbCodeF').classList.remove('hidden'); $('tbCode').focus(); return; }
    connect();
  })();
  $('tbCodeF').onsubmit = (e) => { e.preventDefault(); code = $('tbCode').value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (code.length !== 6) return; history.replaceState(null, '', '?c=' + code); $('tbCodeF').classList.add('hidden'); connect(); };
  $('tbStart').onclick = () => {
    voiceOn = true; ding(); loadHornBuf(); speak('Voice calls are on.');
    $('tbGate').classList.add('hidden');
    try { if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {}); } catch (e) {}
    try { if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {}); } catch (e) {}
  };
  async function load() {
    const { data } = await sb.from('dk_op_boards').select('id,state,updated_at').eq('id', code).maybeSingle();
    return data;
  }
  async function connect() {
    $('tbGateS').textContent = 'Connecting to board ' + code + '…';
    const d = await load();
    if (!d) { $('tbGateS').textContent = 'Board ' + code + ' not found. Check the code on the organizer’s screen.'; $('tbCodeF').classList.remove('hidden'); return; }
    apply(d.state);
    $('tbGateS').textContent = ''; if (!OBS) $('tbStart').classList.remove('hidden');
    ch = sb.channel('board-' + code).on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'dk_op_boards', filter: 'id=eq.' + code }, (p) => { if (p.new && p.new.state) apply(p.new.state); }).subscribe();
    setInterval(async () => { const x = await load().catch(() => null); if (x && x.state && (!B || x.state.at > B.at)) apply(x.state); }, 20000);
  }

  function apply(st) {
    if (!st || !st.v) return;
    const prev = B; B = st;
    document.documentElement.style.setProperty('--brand', st.color || '#39ff14');
    $('tbLogo').src = st.logo || '/icons/dinkykong-logo.png';
    $('tbClub').textContent = st.club || 'DINKYKONG OPEN PLAY';
    $('tbName').textContent = st.name || 'Open play';
    document.title = (st.name || 'Open play') + ' · Court board';
    if (st.join && !$('tbJoin').dataset.url) {
      $('tbJoin').dataset.url = st.join; $('tbJoin').classList.remove('hidden'); $('tbJoinUrl').textContent = st.join.replace(/^https?:\/\//, '');
      PBCommon.loadScript(PBCommon.LIBS.qr).then(() => { const q = qrcode(0, 'M'); q.addData(st.join); q.make(); $('tbQr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 1, scalable: true }); }).catch(() => {});
    }
    paint();
    // new games → call them out
    const calls = [];
    (st.courts || []).forEach((c, k) => { if (c && seen[k] !== c.no) { if (!first) calls.push([k, c]); seen[k] = c.no; } if (!c) delete seen[k]; });
    first = false;
    calls.forEach(([k, c]) => {
      const el = document.querySelector('.tb-court[data-k="' + k + '"]'); if (el) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
      showCall(k, c);
      if (st.voice !== false) { chime(); setTimeout(() => speak('Court ' + (k + 1) + '. ' + c.a.map((p) => sayName(p.n)).join(', and ') + '. Versus. ' + c.b.map((p) => sayName(p.n)).join(', and ') + '. Please proceed to court ' + (k + 1) + '.'), 4700); }
    });
  }
  let callT = null;
  function showCall(k, c) {
    const el = $('tbCall');
    el.innerHTML = '<small>NOW CALLING</small><b>COURT ' + (k + 1) + '</b><div><span>' + faces(c.a) + c.a.map((p) => esc(p.n)).join(' & ') + '</span><em>vs</em><span>' + faces(c.b) + c.b.map((p) => esc(p.n)).join(' & ') + '</span></div>';
    el.classList.remove('hidden', 'go'); void el.offsetWidth; el.classList.add('go');
    clearTimeout(callT); callT = setTimeout(() => el.classList.add('hidden'), 9000);
  }
  function paint() {
    if (!B) return;
    const n = (B.courts || []).length;
    $('tbCourts').dataset.n = n;
    $('tbCourts').innerHTML = (B.courts || []).map((c, k) => c
      ? '<article class="tb-court" data-k="' + k + '"><header><b>COURT ' + (k + 1) + '</b><span>' + (c.label ? esc(c.label) : 'GAME ' + c.no) + ' · TO ' + (B.to || 11) + ' · <time data-at="' + c.at + '">' + mmss(Date.now() - c.at) + '</time></span></header>'
        + '<div class="tb-match"><div class="tb-team a">' + side(c.a) + '</div><em>VS</em><div class="tb-team b">' + side(c.b) + '</div></div></article>'
      : '<article class="tb-court free" data-k="' + k + '"><header><b>COURT ' + (k + 1) + '</b><span>OPEN</span></header><div class="tb-free">' + (B.phase === 'run' ? 'Next game coming up' : 'Waiting to start') + '</div></article>').join('');
    requestAnimationFrame(fit); setTimeout(fit, 1200);
    if (OBS) paintObs();
    $('tbNext').innerHTML = (B.next || []).length ? B.next.map((g, i) => '<div class="tb-nx"><i>' + (i + 1) + '</i><div><b>' + faces(g.a) + g.a.map((p) => esc(p.n)).join(' & ') + '</b><em>vs</em><b>' + faces(g.b) + g.b.map((p) => esc(p.n)).join(' & ') + '</b></div></div>').join('')
      : '<p class="tb-empty">' + (B.phase === 'run' ? 'Everyone is on court.' : B.phase === 'done' ? 'Session finished — thanks for playing!' : 'Check-in is open.') + '</p>';
    const line = B.line || [];
    $('tbWaitN').textContent = line.length ? line.length : '';
    $('tbLine').innerHTML = line.slice(0, 18).map((p, i) => '<li><i>' + (i + 1) + '</i>' + av(p) + '<b>' + esc(p.n) + '</b>' + (p.s ? '<small data-since="' + p.s + '">' + Math.max(0, Math.round((Date.now() - p.s) / 60000)) + 'm</small>' : '') + '</li>').join('')
      + (line.length > 18 ? '<li class="more">+' + (line.length - 18) + ' more</li>' : '') || '<li class="tb-empty">Nobody waiting</li>';
    $('tbStand').innerHTML = (B.stand || []).length ? '<b>TOP</b>' + B.stand.slice(0, 5).map((r, i) => '<span>' + (i + 1) + '. ' + esc(r.n) + ' <i>' + r.w + '–' + r.l + '</i></span>').join('') : '';
  }
  // OBS: a lower third that cycles through the courts, plus an "up next" strip
  let obsI = 0;
  function paintObs() {
    let el = $('obsBar'); if (!el) { el = document.createElement('div'); el.id = 'obsBar'; el.className = 'obs-bar'; document.body.appendChild(el); }
    const on = (B.courts || []).map((c, k) => c && { c, k }).filter(Boolean);
    const cur = on.length ? on[obsI % on.length] : null;
    el.innerHTML = '<div class="obs-l"><img src="' + esc(B.logo || '/icons/dk-badge.webp') + '" alt=""><div><small>' + esc(B.club || 'DINKYKONG OPEN PLAY') + '</small><b>' + esc(B.name || 'Open play') + '</b></div></div>'
      + (cur ? '<div class="obs-m"><span class="obs-court">COURT ' + (cur.k + 1) + '</span><span class="obs-a">' + faces(cur.c.a) + cur.c.a.map((p) => esc(p.n)).join(' & ') + '</span><em>VS</em><span class="obs-b">' + faces(cur.c.b) + cur.c.b.map((p) => esc(p.n)).join(' & ') + '</span></div>' : '<div class="obs-m"><span class="obs-a">Next games coming up</span></div>')
      + ((B.next || [])[0] ? '<div class="obs-n"><small>UP NEXT</small><b>' + B.next[0].a.map((p) => esc(p.n)).join(' & ') + ' vs ' + B.next[0].b.map((p) => esc(p.n)).join(' & ') + '</b></div>' : '');
  }
  if (OBS) setInterval(() => { obsI++; if (B) paintObs(); }, 7000);

  // shrink long names until they fit their side
  function fit() { if (OBS) return; document.querySelectorAll('.tb-team span').forEach((el) => { el.style.fontSize = ''; let f = parseFloat(getComputedStyle(el).fontSize), n = 0; const r = document.createRange(); r.selectNodeContents(el); const over = () => r.getBoundingClientRect().width > el.clientWidth - 2; while (over() && f > 12 && n++ < 40) { f -= 1.5; el.style.fontSize = f + 'px'; } }); }
  window.addEventListener('resize', () => requestAnimationFrame(fit));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => fit());
  setInterval(() => {
    const d = new Date(); $('tbClock').textContent = d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });
    if (B && B.endsAt) { const l = B.endsAt - Date.now(); $('tbLeft').textContent = l > 0 ? Math.ceil(l / 60000) + ' min left' : 'Last games'; } else $('tbLeft').textContent = '';
    document.querySelectorAll('time[data-at]').forEach((t) => { t.textContent = mmss(Date.now() - +t.dataset.at); });
    document.querySelectorAll('[data-since]').forEach((t) => { t.textContent = Math.max(0, Math.round((Date.now() - +t.dataset.since) / 60000)) + 'm'; });
  }, 1000);
})();
