/* DinkyKong Open Play — multi-court open play manager.
 * Check players in, call balanced games onto every court, rotate the paddle stack after each result
 * (winners meet winners, losers meet losers, fewest games first) and keep the standings.
 * Runs on one device (laptop, tablet or phone) and keeps working offline; the session is saved on this device. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const OP = PBEngine.openPlay, esc = PBCommon.esc;
  const KEY = 'aopb.openplay', MAXP = 120, MAXC = 8;

  const fresh = (keep) => Object.assign({
    v: 1, sid: 'op' + Date.now().toString(36), name: '', courts: 2, mode: 'doubles', mix: 'auto', minutes: 120, to: 11,
    phase: 'setup', line: [], rest: [], slots: [], seq: 0, tc: 0, games: 0, startedAt: 0, endsAt: 0, endedAt: 0, log: [], on: null, gone: []
  }, keep || {});
  let S = load() || fresh();
  const undo = [];

  function load() { try { const s = JSON.parse(localStorage.getItem(KEY)); return s && s.v === 1 ? s : null; } catch (e) { return null; } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
  function step(fn) { undo.push(JSON.stringify(S)); if (undo.length > 30) undo.shift(); fn(); save(); render(); }
  function toast(t) { const el = $('opToast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2600); }

  /* ---------- engine bridge ---------- */
  const need = () => (S.mode === 'singles' ? 2 : 4);
  const total = () => S.line.length + S.rest.length + S.slots.reduce((n, s) => n + (s ? s.group.length : 0), 0);
  const mixNow = () => (S.mode === 'singles' ? 'pairs' : S.mix === 'auto' ? (S.line.length + S.slots.reduce((n, s) => n + (s ? s.group.length : 0), 0) >= 9 ? 'mix' : 'pairs') : S.mix);
  const fake = (group, winner) => ({ queue: { kind: 'players', mix: mixNow(), line: S.line, court: group || [], tc: S.tc, seq: S.seq }, settings: { mode: S.mode }, matchOver: winner === 0 || winner === 1, winner });
  const reorder = () => { S.line = OP.order(fake(), S.line); };
  const clean = (v) => String(v || '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 16);
  const names = (g) => g.map((e) => e.name);
  const sides = (g) => (g.length === 4 ? [g.slice(0, 2), g.slice(2)] : [[g[0]], [g[1]]]);
  const sideName = (side) => side.map((e) => e.name).join(' & ');
  const over = () => !!(S.endsAt && Date.now() >= S.endsAt);

  function addNames(text, late) {
    const list = String(text || '').split(/[\n,;]+/).map(clean).filter(Boolean);
    const have = new Set(S.line.concat(S.rest, ...S.slots.map((s) => (s ? s.group : []))).map((e) => e.name));
    let added = 0, dup = 0;
    list.forEach((n) => {
      if (have.has(n)) { dup++; return; }
      if (total() >= MAXP) return;
      const e = { id: 'p' + (++S.seq), name: n }; e.ts = S.tc = Math.max(S.tc + 1, S.seq);
      S.line.push(e); have.add(n); added++;
    });
    if (late && S.phase === 'run') { reorder(); fillCourts(); }
    if (dup) toast(dup === 1 ? 'Already checked in' : dup + ' names were already checked in');
    else if (late && added) toast(added === 1 ? list[0] + ' joined the line' : added + ' players joined the line');
    return added;
  }

  // a DinkyKong member who checked in by QR (or the host's own profile)
  const everyone = () => S.line.concat(S.rest, ...S.slots.map((s) => (s ? s.group : [])));
  function addMember(p) {
    if (!p || !p.id || (S.gone || []).indexOf(p.id) >= 0) return false;
    const all = everyone();
    if (all.some((e) => e.mid === p.id)) { all.forEach((e) => { if (e.mid === p.id) e.rt = S.mode === 'singles' ? p.rs : p.rd; }); return false; }
    if (S.phase === 'done' || total() >= MAXP) return false;
    const nm = clean(p.name || p.handle);
    const guest = all.find((e) => !e.mid && e.name === nm);
    if (guest) { guest.mid = p.id; guest.rt = S.mode === 'singles' ? p.rs : p.rd; return true; }
    let name = nm; let n = 2; while (all.some((e) => e.name === name)) name = (nm.slice(0, 13) + ' ' + n++).slice(0, 16);
    const e = { id: 'p' + (++S.seq), name, mid: p.id, rt: S.mode === 'singles' ? p.rs : p.rd }; e.ts = S.tc = Math.max(S.tc + 1, S.seq);
    S.line.push(e);
    if (S.phase === 'run') { reorder(); fillCourts(); }
    toast(name + ' checked in');
    return true;
  }
  function forget(e) { if (e && e.mid) { S.gone = (S.gone || []).concat(e.mid); if (S.on) PBRank.remove(S.on.id, S.on.secret, e.mid).catch(() => {}); } }

  // call the next game onto court k (front of the line = the next balanced game)
  function callTo(k) {
    if (over() || S.line.length < need()) { S.slots[k] = null; return false; }
    const group = S.line.splice(0, need());
    S.slots[k] = { group, at: Date.now(), no: ++S.games };
    reorder();
    return true;
  }
  function fillCourts() { for (let k = 0; k < S.courts; k++) if (!S.slots[k]) callTo(k); }

  // a game on court k ended: everyone goes back to the stack (winners first), then the next game is called there
  function finish(k, winner, sa, sb) {
    const slot = S.slots[k]; if (!slot) return;
    const st = fake(slot.group, winner), back = OP.back(st);
    if (winner === 0 || winner === 1) {
      const [A, B] = sides(slot.group);
      const m = { no: slot.no, court: k + 1, a: names(A), b: names(B), winner, at: Date.now(), dur: Date.now() - slot.at, ma: A.map((e) => e.mid).filter(Boolean), mb: B.map((e) => e.mid).filter(Boolean) };
      if (sa !== '' && sb !== '' && !isNaN(sa) && !isNaN(sb)) m.score = [+sa, +sb];
      S.log.unshift(m); if (S.log.length > 400) S.log.length = 400;
      if (m.score) duprRecord(m);
    }
    S.tc += back.length;
    S.line = OP.order(fake(), OP.rested(S.line).concat(back));
    S.slots[k] = null;
    if (!over()) callTo(k);
    if (over() && S.slots.every((s) => !s)) endSession();
    setTimeout(syncRanks, 50);
  }
  function voidGame(k) {   // no result: players go back to the front without a game counted
    const slot = S.slots[k]; if (!slot) return;
    S.line = slot.group.map((e) => Object.assign({}, e)).concat(S.line); S.games = Math.max(0, S.games - 1);
    S.slots[k] = null; reorder();
  }
  function duprRecord(m) {
    if (!window.PBDupr) return;
    const st = { id: S.sid + '-' + m.no, matchOver: true, winner: m.winner, gameLog: [{ a: m.score[0], b: m.score[1], winner: m.winner }],
      settings: { mode: S.mode, scoring: 'sideout', label: S.name || 'Open play', names: [m.a.join(' & ').slice(0, 18), m.b.join(' & ').slice(0, 18)], players: [m.a, m.b] } };
    try { PBDupr.record(st, { source: 'open', court: m.court, event: S.name || 'Open play' }); } catch (e) {}
  }
  function endSession() {
    S.slots.forEach((s, k) => { if (s) { S.line = s.group.concat(S.line); S.slots[k] = null; } });
    S.phase = 'done'; S.endedAt = Date.now();
    const on = S.on; if (on) syncRanks().then(() => PBRank.end(on.id, on.secret)).catch(() => {});
  }
  function standings() {
    const all = S.line.concat(S.rest, ...S.slots.map((s) => (s ? s.group : [])));
    return OP.standings({ line: all, court: [] });
  }

  /* ---------- setup ---------- */
  $('sCourts').innerHTML = Array.from({ length: MAXC }, (_, i) => '<button type="button" data-v="' + (i + 1) + '">' + (i + 1) + '</button>').join('');
  function seg(id, key, num) {
    $(id).addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const v = num ? +b.dataset.v : b.dataset.v;
      if (S.phase === 'run' && key === 'courts') { step(() => setCourts(v)); return; }
      if (S.phase === 'run' && key === 'mode') return;
      if (key === 'mode') renameSoon();
      step(() => { S[key] = v; if (S.phase === 'run' && key === 'minutes') S.endsAt = v ? S.startedAt + v * 60000 : 0; if (S.phase === 'run' && key === 'mix') reorder(); });
    });
  }
  seg('sCourts', 'courts', true); seg('sMode', 'mode'); seg('sMix', 'mix'); seg('sMin', 'minutes', true); seg('sTo', 'to', true);
  function setCourts(n) {
    n = Math.max(1, Math.min(MAXC, n));
    for (let k = n; k < S.slots.length; k++) if (S.slots[k]) { S.line = S.slots[k].group.concat(S.line); }
    S.slots.length = Math.min(S.slots.length, n); S.courts = n;
    while (S.slots.length < n) S.slots.push(null);
    reorder(); fillCourts();
  }
  $('sName').addEventListener('input', (e) => { S.name = e.target.value.slice(0, 40); save(); renameSoon(); });
  $('ciForm').onsubmit = (e) => { e.preventDefault(); const v = $('ciName').value; if (!v.trim()) return; step(() => addNames(v)); $('ciName').value = ''; $('ciName').focus(); };
  $('ciName').addEventListener('paste', (e) => {
    const t = (e.clipboardData || window.clipboardData).getData('text');
    if (/[\n,;]/.test(t)) { e.preventDefault(); step(() => addNames(t)); }
  });
  $('ciClear').onclick = () => { if (S.line.length && confirm('Remove all ' + S.line.length + ' checked-in players?')) step(() => { S.line.forEach(forget); S.line = []; }); };
  $('opStart').onclick = () => step(() => {
    S.line.forEach((e) => { delete e.w; delete e.l; delete e.gp; delete e.mate; delete e.just; });
    S.phase = 'run'; S.startedAt = Date.now(); S.endsAt = S.minutes ? S.startedAt + S.minutes * 60000 : 0;
    S.slots = Array.from({ length: S.courts }, () => null); S.games = 0; S.log = [];
    reorder(); fillCourts();
  });

  /* ---------- running ---------- */
  $('lateForm').onsubmit = (e) => { e.preventDefault(); const v = $('lateName').value; if (!v.trim()) return; step(() => addNames(v, true)); $('lateName').value = ''; };
  $('opLine').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const id = b.dataset.id, i = S.line.findIndex((x) => x.id === id); if (i < 0) return;
    if (b.dataset.act === 'rest') step(() => { S.rest.push(S.line.splice(i, 1)[0]); reorder(); });
    if (b.dataset.act === 'del' && confirm('Remove ' + S.line[i].name + ' from the session?')) step(() => { forget(S.line[i]); S.line.splice(i, 1); reorder(); });
  });
  $('ciList').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act="del"]'); if (!b) return;
    step(() => { forget(S.line.find((x) => x.id === b.dataset.id)); S.line = S.line.filter((x) => x.id !== b.dataset.id); });
  });
  $('opRest').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const i = S.rest.findIndex((x) => x.id === b.dataset.id); if (i < 0) return;
    if (b.dataset.act === 'back') step(() => { const p = S.rest.splice(i, 1)[0]; delete p.just; S.line.push(p); reorder(); fillCourts(); });
    if (b.dataset.act === 'del' && confirm('Remove ' + S.rest[i].name + ' from the session?')) step(() => { forget(S.rest[i]); S.rest.splice(i, 1); });
  });
  $('opCourts').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-k]'); if (!b) return;
    const k = +b.dataset.k;
    if (b.dataset.act === 'result') openResult(k, b.dataset.w != null ? +b.dataset.w : null);
    if (b.dataset.act === 'call') step(() => { if (!callTo(k)) toast(over() ? 'Session time is up' : 'Not enough players waiting'); });
  });

  /* ---------- result dialog ---------- */
  let resK = -1;
  function openResult(k, w) {
    const slot = S.slots[k]; if (!slot) return; resK = k;
    const [A, B] = sides(slot.group);
    $('resTitle').textContent = 'Court ' + (k + 1) + ' · game ' + slot.no;
    $('resA').textContent = sideName(A); $('resB').textContent = sideName(B);
    $('resSa').value = ''; $('resSb').value = '';
    document.querySelectorAll('input[name="resWin"]').forEach((r) => { r.checked = w != null && +r.value === w; });
    paintRes(); $('resModal').classList.remove('hidden');
    setTimeout(() => (w != null ? $(w === 0 ? 'resSa' : 'resSb') : document.querySelector('input[name="resWin"]')).focus(), 30);
  }
  function winSel() { const r = document.querySelector('input[name="resWin"]:checked'); return r ? +r.value : null; }
  function paintRes() {
    const w = winSel();
    document.querySelectorAll('.op-res-t').forEach((l) => l.classList.toggle('on', w != null && +l.dataset.s === w));
    $('resSave').disabled = w == null;
  }
  $('resForm').addEventListener('change', paintRes);
  ['resSa', 'resSb'].forEach((id, i) => $(id).addEventListener('input', (e) => {
    e.target.value = e.target.value.replace(/\D/g, '').slice(0, 2);
    const a = $('resSa').value, b = $('resSb').value;   // the higher score picks the winner
    if (a !== '' && b !== '' && +a !== +b) { document.querySelectorAll('input[name="resWin"]').forEach((r) => { r.checked = +r.value === (+a > +b ? 0 : 1); }); paintRes(); }
  }));
  const closeRes = () => { $('resModal').classList.add('hidden'); resK = -1; };
  $('resCancel').onclick = closeRes;
  $('resModal').addEventListener('click', (e) => { if (e.target === $('resModal')) closeRes(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && resK >= 0) closeRes(); });
  $('resForm').onsubmit = (e) => {
    e.preventDefault(); const w = winSel(), k = resK; if (w == null || k < 0) return;
    let a = $('resSa').value, b = $('resSb').value;
    if ((a === '') !== (b === '')) { toast('Enter both scores, or leave both empty'); return; }
    if (a !== '' && ((+a > +b ? 0 : 1) !== w || +a === +b)) { toast('The winner needs the higher score'); return; }
    closeRes();
    step(() => finish(k, w, a, b));
    const slot = S.slots[k]; toast(slot ? 'Court ' + (k + 1) + ': next game called' : 'Court ' + (k + 1) + ' is free');
  };
  $('resVoid').onclick = () => { const k = resK; closeRes(); step(() => voidGame(k)); toast('Players are back at the front of the line'); };

  /* ---------- header ---------- */
  $('opUndo').onclick = () => {
    const s = undo.pop(); if (!s) return; const prev = S; S = JSON.parse(s);
    const keep = new Set(S.log.map((m) => m.no));
    (prev.log || []).forEach((m) => { if (m.rk && !keep.has(m.no) && prev.on) PBRank.unrecord(prev.on.id, prev.on.secret, S.sid + '-g' + m.no).catch(() => {}); });
    S.on = prev.on; S.gone = prev.gone; save(); render(); toast('Undone');
  };
  $('opEnd').onclick = () => { if (confirm('End the session now? Games in progress are not counted.')) step(endSession); };
  $('opTv').onclick = () => {
    const on = !document.body.classList.contains('tv'); document.body.classList.toggle('tv', on);
    $('opTv').textContent = on ? 'Exit TV board' : 'TV board';
    if (on && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    render();
  };
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('tv')) $('opTv').click(); });
  $('doneNew').onclick = () => {
    const players = standings().map((p) => p.name);
    const keep = confirm('Start a new session with the same ' + players.length + ' players checked in?');
    step(() => { S = fresh({ name: S.name, courts: S.courts, mode: S.mode, mix: S.mix, minutes: S.minutes, to: S.to }); if (keep) { addNames(players.join('\n')); } });
    qrFor = ''; ensureOnline();
  };
  $('doneCopy').onclick = () => {
    const rows = standings();
    const t = (S.name || 'DinkyKong Open Play') + ' — final standings\n' + rows.map((p, i) => (i + 1) + '. ' + p.name + '  ' + p.w + 'W-' + p.l + 'L').join('\n') + '\n\n' + S.log.length + ' games · dinkykong.pro';
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Results copied'), () => prompt('Copy the results:', t));
  };

  /* ---------- DinkyKong members: QR check-in + ranking ---------- */
  let qrFor = '', polling = false, renT = 0, lastErr = '';
  function renameSoon() { clearTimeout(renT); renT = setTimeout(() => { if (S.on) PBRank.rename(S.on.id, S.on.secret, S.name, S.mode === 'singles' ? 'S' : 'D').catch(() => {}); }, 900); }
  async function ensureOnline() {
    if (S.phase === 'done' || (S.on && S.on.id)) return;
    try {
      const sec = PBRank.secret();
      const r = await PBRank.create('open', S.name, S.mode === 'singles' ? 'S' : 'D', sec);
      if (S.on && S.on.id) return;
      S.on = { id: r.id, code: r.code, secret: sec, host: null }; save(); lastErr = '';
      if (!r.host && PBAuth.user) await PBRank.claim(r.code).catch(() => {});
      poll();
    } catch (e) { lastErr = PBRank.msg(e); paintQr(); }
  }
  async function poll() {
    if (!S.on || polling || document.hidden) return;
    polling = true;
    try {
      const st = await PBRank.state(S.on.id, S.on.secret);
      lastErr = '';
      S.on.host = st.host || null;
      let changed = false;
      if (S.phase !== 'done') (st.players || []).forEach((p) => { if (addMember(p)) changed = true; });
      save(); if (changed) render(); else paintQr();
      syncRanks();
    } catch (e) {
      if (e.code === 'NO_SESSION' || e.code === 'NOT_HOST') { S.on = null; save(); qrFor = ''; ensureOnline(); }
      else { lastErr = PBRank.msg(e); paintQr(); }
    }
    polling = false;
  }
  let syncing = null;
  function syncRanks() {
    if (syncing) return syncing;
    const on = S.on; if (!on || !on.host) return Promise.resolve();
    const todo = S.log.filter((m) => !m.rk && ((m.ma || []).length + (m.mb || []).length) > 0);
    if (!todo.length) return Promise.resolve();
    syncing = (async () => {
      for (const m of todo.slice().reverse()) {
        try {
          const r = await PBRank.record(on.id, on.secret, S.sid + '-g' + m.no, S.mode === 'singles' ? 'S' : 'D', m.ma, m.mb, m.winner, m.score ? m.score[0] : null, m.score ? m.score[1] : null);
          const live = S.log.find((x) => x.no === m.no); if (live) { live.rk = 1; if (r && r.delta_a != null) live.d = [r.delta_a, r.delta_b]; }
        } catch (e) { break; }
      }
      save();
    })().finally(() => { syncing = null; });
    return syncing;
  }
  async function paintQr() {
    const on = S.on, host = on && on.host;
    ['qrCode', 'qrCode2'].forEach((id) => { $(id).textContent = on ? on.code : '······'; });
    const hostTxt = !on ? (lastErr || 'Connecting…') + ' — add players by name meanwhile.'
      : host ? 'Hosted by @' + host.handle + ' · members’ games count for DinkyKong ranking'
      : PBAuth && PBAuth.user ? 'Create your DinkyKong profile to host ranked games.' : 'No host yet — a member taps “Host with my phone” to start ranked games.';
    $('qrHost').innerHTML = PBRank.esc(hostTxt) + (on && !host ? ' <button type="button" class="op-link" id="hostQrBtn">' + (showHost ? 'Show check-in QR' : 'Host with my phone') + '</button>' : '');
    $('qrHost2').textContent = host ? 'Hosted by @' + host.handle : on ? 'Not ranked yet: no host' : '';
    const b = $('hostQrBtn'); if (b) b.onclick = () => { showHost = !showHost; qrFor = ''; paintQr(); };
    if (host && showHost) { showHost = false; qrFor = ''; }
    $('qrTitle').textContent = showHost && on && !host ? 'Host: scan with your DinkyKong profile' : 'Members: scan to check in';
    const want = on ? (showHost && !host ? 'h' : 'j') + on.code : '';
    if (want === qrFor) return; qrFor = want;
    if (!on) { $('qrImg').innerHTML = '<span class="op-qr-wait"></span>'; $('qrImg2').innerHTML = ''; return; }
    const svg = await PBRank.qrSvg(showHost && !host ? PBRank.hostUrl(on.code) : PBRank.joinUrl(on.code), 5);
    const svg2 = await PBRank.qrSvg(PBRank.joinUrl(on.code), 4);
    $('qrImg').innerHTML = svg || '<span class="op-qr-off">QR needs internet once.<br>Use the code.</span>'; $('qrImg2').innerHTML = svg2;
  }
  let showHost = false;
  setInterval(poll, 4000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  window.addEventListener('online', () => { ensureOnline(); poll(); });

  /* ---------- render ---------- */
  const mmss = (ms) => { ms = Math.max(0, ms); const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60; return m >= 60 ? Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm' : m + ':' + String(s).padStart(2, '0'); };
  const tag = (e, full) => (e.mid ? '<em class="op-mb" title="DinkyKong member · ranked' + (e.rt ? ' · rating ' + e.rt : '') + '">★' + (e.rt && full ? ' ' + e.rt : '') + '</em>' : '<em class="op-gs" title="Guest · not ranked">guest</em>');
  const rec = (e) => tag(e) + (e.gp ? '<small>' + (e.w || 0) + '–' + (e.l || 0) + '</small>' : '<small class="new">NEW</small>');
  function segOn(id, v) { document.querySelectorAll('#' + id + ' button').forEach((b) => b.classList.toggle('on', String(b.dataset.v) === String(v))); }

  function render() {
    $('op').dataset.phase = S.phase;
    segOn('sCourts', S.courts); segOn('sMode', S.mode); segOn('sMix', S.mix); segOn('sMin', S.minutes); segOn('sTo', S.to);
    $('sMixRow').classList.toggle('hidden', S.mode === 'singles');
    if (document.activeElement !== $('sName')) $('sName').value = S.name;
    $('opUndo').disabled = !undo.length;
    $('opEnd').classList.toggle('hidden', S.phase !== 'run');
    $('opTv').classList.toggle('hidden', S.phase !== 'run');
    if (S.phase === 'setup') renderSetup(); else if (S.phase === 'run') renderRun(); else renderDone();
    paintQr(); tick();
  }
  function renderSetup() {
    const n = S.line.length, nd = need();
    $('ciCount').textContent = n + (n === 1 ? ' player' : ' players');
    $('ciList').innerHTML = S.line.map((e, i) => '<li><span class="op-n">' + (i + 1) + '</span><b>' + esc(e.name) + '</b>' + tag(e, true) + '<button type="button" class="op-x" data-act="del" data-id="' + e.id + '" aria-label="Remove ' + esc(e.name) + '">✕</button></li>').join('') || '<li class="op-empty">Add the players who are here. You can paste a whole list.</li>';
    $('opStart').disabled = n < nd;
    const courtsUsed = Math.min(S.courts, Math.floor(n / nd));
    $('ciNeed').textContent = n < nd ? 'At least ' + nd + ' players to start.' : courtsUsed + ' of ' + S.courts + ' court' + (S.courts > 1 ? 's' : '') + ' will be filled · ' + Math.max(0, n - courtsUsed * nd) + ' waiting';
  }
  function courtHtml(k) {
    const s = S.slots[k];
    if (!s) {
      const can = !over() && S.line.length >= need();
      return '<article class="op-court free"><header><b>COURT ' + (k + 1) + '</b><span>' + (over() ? 'Session time is up' : 'Free') + '</span></header>'
        + '<div class="op-free">' + (can ? '<button type="button" class="op-btn" data-act="call" data-k="' + k + '">Call next game</button>' : '<p>' + (over() ? 'No new games after the time limit.' : 'Waiting for ' + need() + ' players') + '</p>') + '</div></article>';
    }
    const [A, B] = sides(s.group);
    const team = (side, w) => '<button type="button" class="op-team t' + w + '" data-act="result" data-k="' + k + '" data-w="' + w + '">' + side.map((e) => '<span' + (e.name.length > 9 ? ' class="lg"' : '') + '>' + esc(e.name) + (e.mid ? '<em class="op-mb" title="Ranked member">★</em>' : '') + (e.gp ? '<small>' + (e.w || 0) + '–' + (e.l || 0) + '</small>' : '<small class="new">NEW</small>') + '</span>').join('') + '<i>' + (w ? 'B' : 'A') + ' won</i></button>';
    return '<article class="op-court"><header><b>COURT ' + (k + 1) + '</b><span>Game ' + s.no + ' · to ' + S.to + ' · <time data-since="' + s.at + '">' + mmss(Date.now() - s.at) + '</time></span></header>'
      + '<div class="op-match">' + team(A, 0) + '<em>VS</em>' + team(B, 1) + '</div>'
      + '<button type="button" class="op-link" data-act="result" data-k="' + k + '">Enter result</button></article>';
  }
  function renderRun() {
    $('opCourts').dataset.n = S.courts;
    $('opCourts').innerHTML = S.slots.map((_, k) => courtHtml(k)).join('');
    // up next: the next blocks of the projected line
    const nd = need(), blocks = [];
    for (let i = 0; i + nd <= S.line.length && blocks.length < 3; i += nd) blocks.push(S.line.slice(i, i + nd));
    $('opNext').innerHTML = blocks.map((g, i) => { const [A, B] = sides(g); return '<div class="op-nx"><span>' + (i + 1) + '</span><b>' + esc(sideName(A)) + '</b><em>vs</em><b>' + esc(sideName(B)) + '</b></div>'; }).join('')
      || '<p class="op-empty">' + (over() ? 'Session time is up — finishing the last games.' : 'Everyone is on court. The next game is called when a court finishes.') + '</p>';
    $('lnCount').textContent = S.line.length ? S.line.length + ' waiting' : '';
    $('opLine').innerHTML = S.line.map((e, i) => '<li><span class="op-n">' + (i + 1) + '</span><b>' + esc(e.name) + '</b>' + rec(e)
      + '<button type="button" class="op-x txt" data-act="rest" data-id="' + e.id + '" title="Sit out (water break, injury…)">Sit out</button>'
      + '<button type="button" class="op-x" data-act="del" data-id="' + e.id + '" aria-label="Remove ' + esc(e.name) + '">✕</button></li>').join('') || '<li class="op-empty">Nobody waiting.</li>';
    $('opRestWrap').classList.toggle('hidden', !S.rest.length);
    $('opRest').innerHTML = S.rest.map((e) => '<li><b>' + esc(e.name) + '</b>' + rec(e) + '<button type="button" class="op-x txt" data-act="back" data-id="' + e.id + '">Back in</button><button type="button" class="op-x" data-act="del" data-id="' + e.id + '" aria-label="Remove ' + esc(e.name) + '">✕</button></li>').join('');
    $('opStand').innerHTML = standTable(standings().slice(0, 12));
  }
  function standTable(rows) {
    return '<thead><tr><th>#</th><th>Player</th><th>W</th><th>L</th><th>GP</th></tr></thead><tbody>'
      + rows.map((p, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(p.name) + '</td><td>' + p.w + '</td><td>' + p.l + '</td><td>' + p.gp + '</td></tr>').join('')
      + '</tbody>';
  }
  function renderDone() {
    const rows = standings();
    $('doneTitle').textContent = (S.name || 'Open play') + ' · final standings';
    $('doneSub').textContent = S.log.length + ' game' + (S.log.length === 1 ? '' : 's') + ' on ' + S.courts + ' court' + (S.courts > 1 ? 's' : '') + ' · ' + mmss((S.endedAt || Date.now()) - S.startedAt)
      + (S.log.some((m) => m.score) ? ' · scored games are in DUPR results' : '');
    $('doneStand').innerHTML = standTable(rows);
  }
  function tick() {
    document.querySelectorAll('time[data-since]').forEach((t) => { t.textContent = mmss(Date.now() - +t.dataset.since); });
    const c = $('opClock');
    if (S.phase === 'run') {
      c.classList.remove('hidden');
      c.textContent = S.endsAt ? (over() ? 'Time is up · last games' : mmss(S.endsAt - Date.now()) + ' left') : mmss(Date.now() - S.startedAt) + ' played';
      c.classList.toggle('warn', !!S.endsAt && S.endsAt - Date.now() < 10 * 60000);
      if (over() && S.slots.every((s) => !s)) { endSession(); save(); render(); }
      else if (over() && !tick.flagged) { tick.flagged = true; renderRun(); }
    } else c.classList.add('hidden');
  }
  setInterval(tick, 1000);
  window.addEventListener('storage', (e) => { if (e.key === KEY) { const s = load(); if (s) { S = s; render(); } } });
  if (S.phase === 'run' && S.slots.length !== S.courts) setCourts(S.courts);
  render();
  ensureOnline();
  if (window.PBAuth && PBAuth.enabled) PBAuth.init().then(() => { const mine = () => { if (S.on && !S.on.host && PBAuth.user) PBRank.claim(S.on.code).then(poll).catch(() => {}); }; mine(); PBAuth.onChange(() => { mine(); poll(); }); }).catch(() => {});
  PBCommon.keepAwake && PBCommon.keepAwake();
  PBCommon.registerSW && PBCommon.registerSW();
})();
