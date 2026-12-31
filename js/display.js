(function () {
  const { seg, store, ICON, keepAwake, registerSW, loadScript, LIBS, esc } = PBCommon;
  const E = PBEngine;
  const $ = (id) => document.getElementById(id);

  registerSW();

  /* ---------- State ---------- */
  let state = store.get('aopb.state', null);
  if (!state || state.v !== 1) state = E.newMatch();
  state = E.ensure(state);
  // A refresh after a finished match starts a fresh match (same names & settings) instead of sticking on the winner screen
  if (state.matchOver) { state = E.newMatch(state.settings); store.set('aopb.state', state); }
  // Open Play court link (from the organizer's courts screen): index.html?opc=BOARD&k=0&no=12&a=ANA|BEN&b=CARLO|JO&to=11
  // starts this game with those names; the final score is sent back to Open Play.
  (function () {
    const q = new URLSearchParams(location.search); if (!q.get('opc')) return;
    const tn = (L) => { const full = L.join(' & '); return (full.length <= 18 ? full : L.map((n) => n.split(' ')[0]).join(' & ')).slice(0, 18); };
    const A = (q.get('a') || '').split('|').filter(Boolean), B = (q.get('b') || '').split('|').filter(Boolean), k = +q.get('k') || 0;
    state = E.newMatch(Object.assign({}, state.settings, { mode: A.length > 1 ? 'doubles' : 'singles', target: +q.get('to') || 11, bestOf: 1, label: 'OPEN PLAY · COURT ' + (k + 1),
      names: [tn(A) || 'TEAM A', tn(B) || 'TEAM B'], players: [[A[0] || '', A[1] || ''], [B[0] || '', B[1] || '']] }));
    state.op = { c: String(q.get('opc')).toUpperCase().slice(0, 6), k, no: +q.get('no') || 0 };
    store.set('aopb.state', state);
    try { localStorage.setItem('aopb.role', 'display'); sessionStorage.setItem('aopb.tabRole', 'display'); } catch (e) {}
    history.replaceState(null, '', location.pathname);
  })();
  function opReport() {
    const o = state.op; if (!o || o.sent || !state.matchOver || !window.PB_CONFIG || !PB_CONFIG.supabaseUrl) return;
    o.sent = true; store.set('aopb.state', state);
    const g = state.gameLog[state.gameLog.length - 1] || {};
    fetch(PB_CONFIG.supabaseUrl + '/rest/v1/rpc/dk_op_result', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: PB_CONFIG.supabaseAnonKey, Authorization: 'Bearer ' + PB_CONFIG.supabaseAnonKey },
      body: JSON.stringify({ p_board: o.c, p_k: o.k, p_no: o.no, p_winner: state.winner, p_sa: g.a == null ? null : g.a, p_sb: g.b == null ? null : g.b }) }).catch(() => { o.sent = false; });
  }

  // referee asked for the next Open Play game on this court: load it from the organizer's live board,
  // or ask the organizer's screen to call it (it answers within seconds while the Open Play screen is open)
  const opTn = (L) => { const full = L.join(' & '); return (full.length <= 18 ? full : L.map((n) => n.split(' ')[0]).join(' & ')).slice(0, 18); };
  async function opBoard(c) {
    const r = await fetch(PB_CONFIG.supabaseUrl + '/rest/v1/dk_op_boards?select=state&id=eq.' + encodeURIComponent(c), { headers: { apikey: PB_CONFIG.supabaseAnonKey, Authorization: 'Bearer ' + PB_CONFIG.supabaseAnonKey } });
    const d = await r.json(); return d && d[0] && d[0].state;
  }
  let opWait = null;
  async function opNext(reply) {
    const o = state.op; if (!o || !window.PB_CONFIG || !PB_CONFIG.supabaseUrl) { reply && reply({ t: 'opNext', ok: false, msg: 'Not an Open Play court' }); return; }
    const tryLoad = async () => {
      const b = await opBoard(o.c).catch(() => null);
      if (!b || b.phase === 'done') return b && b.phase === 'done' ? 'done' : null;
      const c = (b.courts || [])[o.k];
      if (c && c.no && c.no !== o.no) {
        const A = c.a.map((p) => p.n), B = c.b.map((p) => p.n);
        state = E.newMatch(Object.assign({}, state.settings, { mode: A.length > 1 ? 'doubles' : 'singles', target: +b.to || state.settings.target || 11, bestOf: 1, label: 'OPEN PLAY · COURT ' + (o.k + 1),
          names: [opTn(A) || 'TEAM A', opTn(B) || 'TEAM B'], players: [[A[0] || '', A[1] || ''], [B[0] || '', B[1] || '']] }));
        state.op = { c: o.c, k: o.k, no: c.no };
        save(); render(); if (link) link.broadcast(E.publicState(state));
        return 'ok';
      }
      return null;
    };
    clearInterval(opWait);
    let r = await tryLoad();
    if (r === 'ok') { reply && reply({ t: 'opNext', ok: true }); return; }
    if (r === 'done') { reply && reply({ t: 'opNext', ok: false, msg: 'The open play session has ended' }); return; }
    fetch(PB_CONFIG.supabaseUrl + '/rest/v1/rpc/dk_op_next', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: PB_CONFIG.supabaseAnonKey, Authorization: 'Bearer ' + PB_CONFIG.supabaseAnonKey },
      body: JSON.stringify({ p_board: o.c, p_k: o.k, p_no: o.no }) }).catch(() => {});
    reply && reply({ t: 'opNext', wait: true });
    let n = 0;
    opWait = setInterval(async () => {
      n++; r = await tryLoad();
      if (r === 'ok') { clearInterval(opWait); try { link && link.broadcastMsg({ t: 'opNext', ok: true }); } catch (e) {} }
      else if (r === 'done' || n > 40) { clearInterval(opWait); try { link && link.broadcastMsg({ t: 'opNext', ok: false, msg: r === 'done' ? 'The open play session has ended' : 'No answer from the organizer — ask them to call the next game' }); } catch (e) {} }
    }, 3000);
  }

  let code = store.get('aopb.code', null);
  if (!code) { code = PBLink.makeCode(); store.set('aopb.code', code); }
  const remoteUrl = () => new URL('remote.html?c=' + code, location.href).href;

  let link = null;
  let lastEventT = state.lastEvent ? state.lastEvent.t : 0;
  let lastMatchId = state.id;
  let prevScore = state.score.slice();
  let everPaired = false;

  function save() { store.set('aopb.state', state); }
  let duprOver = null;

  /* ---------- Rendering ---------- */
  function sideTeam(side) { return state.swapped ? 1 - side : side; } // side 0 = left

  function renderTeam(el, team, pub) {
    const s = state.settings;
    el.style.setProperty('--c', s.colors[team]);
    el.classList.toggle('serving', state.serving === team && !state.matchOver && !state.playForServe);
    el.querySelector('.team-name').textContent = s.names[team];
    const scoreEl = el.querySelector('.team-score');
    if (scoreEl.dataset.v !== String(state.score[team])) {
      scoreEl.dataset.v = state.score[team];
      scoreEl.innerHTML = seg(state.score[team], 2);
      if (state.score[team] > prevScore[team]) { scoreEl.classList.remove('bump'); void scoreEl.offsetWidth; scoreEl.classList.add('bump'); }
    }
    const tag = el.querySelector('.serve-tag');
    const dbl = s.mode === 'doubles' && s.scoring === 'sideout';
    const who = dbl ? (state.serverNum === 1 ? '1st server' : '2nd server') : 'Serving';
    const named = pub.hasPlayers ? esc(pub.serverName) + ' · ' : '';
    tag.innerHTML = ICON.ball + '<div>' + named + who + '<small>from ' + pub.serveSide.toLowerCase() + '</small></div>';
    const pl = el.querySelector('.team-players');
    pl.innerHTML = pub.hasPlayers ? pub.court[team].map((p) =>
      '<span class="pl' + (p.serving ? ' on' : '') + '">' + (s.mode === 'doubles' ? '<i>' + p.side + '</i>' : '') + esc(p.name) + '</span>').join('') : '';
    const need = Math.ceil(s.bestOf / 2);
    const pips = el.querySelector('.pips');
    if (s.bestOf > 1) {
      let h = '';
      for (let i = 0; i < need; i++) h += '<span class="pip' + (i < state.games[team] ? ' on' : '') + '"></span>';
      pips.innerHTML = h;
    } else pips.innerHTML = '';
  }

  /* ---------- ranked game QRs on the team panels ---------- */
  let rankUI = null; const rankQrCache = {};
  function rankQr(url) {
    if (rankQrCache[url]) return rankQrCache[url];
    if (typeof qrcode === 'undefined') return '';
    const q = qrcode(0, 'M'); q.addData(url); q.make();
    return (rankQrCache[url] = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }));
  }
  function renderRank() {
    ['teamL', 'teamR'].forEach((pid, side) => {
      const el = $(pid); let box = el.querySelector('.rk-qrs');
      const team = sideTeam(side);
      const spots = rankUI ? (rankUI.mode === 'S' ? [0] : [0, 1]).map((i) => team * 2 + i + 1) : [];
      const show = rankUI && rankUI.code && !rankUI.over && !state.matchOver && spots.some((n) => !rankUI.slots[n]);   // gone once the whole team has joined
      if (!show) { if (box) box.remove(); el.classList.remove('rk-on'); return; }
      if (!box) { box = document.createElement('div'); box.className = 'rk-qrs'; el.appendChild(box); }
      const base = location.origin + '/?join=' + rankUI.code + '&slot=';
      const html = '<div class="rk-qrs-h">★ RANKED</div>' + spots.map((n) => {
        const who = rankUI.slots[n];
        return who ? '<div class="rk-spot ok"><b>P' + n + '</b><span>' + esc(who) + '</span><i>✓ joined</i></div>'
          : '<div class="rk-spot"><b>P' + n + '</b><div class="rk-qr">' + (rankQr(base + n) || '<small>' + rankUI.code + '</small>') + '</div><i>Scan with your DinkyKong profile</i></div>';
      }).join('');
      if (box.dataset.h !== html) { box.innerHTML = html; box.dataset.h = html; }
      el.classList.add('rk-on');
    });
  }

  function render() {
    const s = state.settings;
    document.documentElement.style.setProperty('--team-a', s.colors[0]);
    document.documentElement.style.setProperty('--team-b', s.colors[1]);
    const pub = E.publicState(state);
    renderTeam($('teamL'), sideTeam(0), pub);
    renderTeam($('teamR'), sideTeam(1), pub);
    if (rankUI) renderRank();

    const parts = [];
    parts.push(s.bestOf > 1 ? 'GAME <b>' + state.gameNo + '</b> · BEST OF ' + s.bestOf : 'SINGLE GAME');
    parts.push('TO ' + s.target);
    parts.push(s.scoring === 'rally' ? 'RALLY' : (s.mode === 'doubles' ? 'DOUBLES' : 'SINGLES'));
    $('meta').innerHTML = parts.join(' · ');

    $('callout').innerHTML = state.playForServe ? '<span class="pfs-call">SERVE RALLY</span>' : seg(E.callout(state));
    $('pfsBanner').classList.toggle('hidden', !state.playForServe);
    $('history').innerHTML = state.gameLog.map((g, i) => '<span>G' + (i + 1) + ' <b>' + g.a + '–' + g.b + '</b></span>').join('');

    // End-of-game / match overlay
    const end = $('endOverlay');
    if (state.matchOver) {
      $('endEyebrow').textContent = 'Match winner';
      $('endName').textContent = s.names[state.winner];
      $('endName').style.color = s.colors[state.winner];
      $('endGames').innerHTML = state.gameLog.map((g) => '<span>' + g.a + '–' + g.b + '</span>').join('');
      $('endHint').textContent = 'Start a new match from the remote · N';
      end.classList.remove('hidden');
    } else if (state.gameOver) {
      const w = state.gameLog[state.gameLog.length - 1].winner;
      $('endEyebrow').textContent = 'Game ' + state.gameNo;
      $('endName').textContent = s.names[w];
      $('endName').style.color = s.colors[w];
      $('endGames').innerHTML = '<span>' + state.games[0] + ' – ' + state.games[1] + ' in games</span>';
      $('endHint').textContent = 'Tap “Next game” on the remote · N';
      end.classList.remove('hidden');
    } else end.classList.add('hidden');

    // DUPR results log (this computer): every finished match, ready for the DUPR CSV
    if (window.PBDupr) {
      if (state.matchOver) { PBDupr.record(state, { source: state.queue && state.queue.on ? 'open' : 'board' }); duprOver = state.id; }
      else if (duprOver === state.id) { PBDupr.unrecord(state.id); duprOver = null; }   // final was undone
    }
    if (state.matchOver) opReport();
    renderQueue();
    // open play: the end overlay tells who is next
    const q = state.queue;
    if (q && q.on && state.matchOver) {
      const nx = E.publicState(state).queue.next;
      $('endHint').innerHTML = nx ? 'NEXT UP: <b>' + esc(nx.names[0]) + '</b> vs <b>' + esc(nx.names[1]) + '</b> · tap “Next players” on the remote' : 'Tap “Next players” on the remote';
    }
    // New match with named teams: announce who is playing ("Net Ninjas, Juan and Maria, versus …")
    if (state.id !== lastMatchId) { lastMatchId = state.id; if (state.lastEvent && state.lastEvent.type === 'qcall') queueCall(); else announceTeams(); }
    // Event toast
    const ev = state.lastEvent;
    if (ev && ev.t !== lastEventT) {
      lastEventT = ev.t;
      const map = { toss: (s.names[ev.team] || '') + ' WINS THE TOSS', timein: 'TIME IN', pfs: (s.names[ev.team] || '') + ' SERVES FIRST', partners: 'POSITIONS FIXED', sideout: 'SIDE OUT', second: '2ND SERVER', swap: ev.auto ? 'SWITCH ENDS' : 'SIDES SWAPPED', undo: 'UNDO', newgame: 'GAME ' + state.gameNo };
      const scoreEv = { point: 1, sideout: 1, second: 1, undo: 1, server: 1 }[ev.type] && !state.gameOver && !state.matchOver && !state.playForServe;
      if (scoreEv) callFlash(map[ev.type] || '', ev.team != null ? s.colors[ev.team] : null);   // big score call so small screens can read it
      else if (map[ev.type]) toast(map[ev.type], ev.team != null ? s.colors[ev.team] : null);
      announce(ev);
    }
    prevScore = state.score.slice();
  }

  // Voice: a loud female voice calls the score (e.g. "four, two, one") and announces the winner
  function nameItem(t) {
    const n = String(state.settings.names[t] || '').trim();
    if (!n || /^TEAM [AB]$/i.test(n)) return t ? 'teamb' : 'teama';
    return { tts: n.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()), fallback: t ? 'teamb' : 'teama' };
  }
  /* ---------- Open play (paddle queue) ---------- */
  const fmtLeft = (ms) => { const t = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };
  function renderQueue() {
    const q = state.queue, el = $('qStrip'); if (!el) return;
    const show = !!(q && (q.on || q.done) && (q.on || q.line.length));
    el.classList.toggle('hidden', !show); document.body.classList.toggle('q-on', show);
    if (!show) return;
    const pub = E.publicState(state).queue;
    $('qsTime').textContent = q.done ? 'FINISHED' : (q.endsAt ? fmtLeft(q.endsAt - Date.now()) + ' LEFT' : 'NO TIME LIMIT') + ' · GAME ' + q.games;
    $('qsTime').classList.toggle('over', !!(q.on && q.endsAt && Date.now() >= q.endsAt));
    $('qsNext').innerHTML = q.done ? 'Thank you for playing!' : pub.next ? 'NEXT: <b>' + esc(pub.next.names[0]) + '</b> vs <b>' + esc(pub.next.names[1]) + '</b>' : 'Waiting for more players';
    $('qsLine').innerHTML = q.line.map((e, i) => '<span><i>' + (i + 1) + '</i>' + esc(e.name) + (e.gp ? '<u>' + (e.w || 0) + '–' + (e.l || 0) + '</u>' : '') + '</span>').join('') || '<span class="em">Line is empty</span>';
  }
  setInterval(() => { if (state && state.queue && state.queue.on) renderQueue(); }, 1000);
  let qCallT = 0;
  function queueCall() {
    const s = state.settings, q = state.queue || {}, tc = (n) => String(n || '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    const pl = (t) => ((s.players || [])[t] || []).filter(Boolean);
    const c = q.court || [], half = c.length / 2, rec = (e) => e && e.gp ? '<span class="qc-r">' + (e.w || 0) + '–' + (e.l || 0) + '</span>' : '';
    const who = (t) => q.kind === 'teams' ? esc(s.names[t]) + rec(c[t]) + (pl(t).length ? '<small>' + pl(t).map(esc).join(' · ') + '</small>' : '') : pl(t).map((n, i) => esc(n) + rec(c[t * half + i])).join('<br>');
    $('qCall').querySelector('.qc-vs').classList.remove('hidden'); $('qCall').classList.remove('stand'); if ($('qcStand')) $('qcStand').classList.add('hidden');
    $('qcTag').textContent = 'NOW PLAYING · GAME ' + (q.games || 1);
    $('qcA').innerHTML = who(0); $('qcA').style.color = s.colors[0];
    $('qcB').innerHTML = who(1); $('qcB').style.color = s.colors[1];
    $('qcSub').textContent = q.endsAt ? 'Please go to the court · ' + fmtLeft(q.endsAt - Date.now()) + ' left in open play' : 'Please go to the court';
    $('qCall').classList.remove('hidden'); clearTimeout(qCallT); qCallT = setTimeout(() => $('qCall').classList.add('hidden'), 9000);
    if (!window.PBVoice || s.voice === 0) return;
    const say = (t) => q.kind === 'teams' ? tc(s.names[t]) : pl(t).map(tc).join(', and ');
    PBVoice.say([{ horn: true }, 'tag', { gap: .25 }, { tts: 'Now playing, game ' + (q.games || 1) + '.', rate: .9 }, { tts: say(0) + '.', rate: .8 }, { gap: .15 }, { tts: 'versus.', rate: .85 }, { gap: .15 }, { tts: say(1) + '.', rate: .8 }, { gap: .2 }, { tts: 'Please go to the court.', rate: .9 }]);
  }
  function queueDone() {
    const st = (E.publicState(state).queue || {}).standings || [];
    $('qcTag').textContent = st.length ? 'OPEN PLAY FINISHED · STANDINGS' : 'OPEN PLAY FINISHED'; $('qcA').innerHTML = ''; $('qcB').innerHTML = '';
    $('qCall').querySelector('.qc-vs').classList.toggle('hidden', !!st.length); $('qCall').classList.toggle('stand', !!st.length);
    let tb = $('qcStand'); if (!tb) { tb = document.createElement('div'); tb.id = 'qcStand'; tb.className = 'qc-stand'; $('qcSub').before(tb); }
    tb.innerHTML = st.slice(0, 16).map((x, k) => '<div><i>' + (k + 1) + '</i><b>' + esc(x.name) + '</b><em>' + x.w + '–' + x.l + '</em></div>').join(''); tb.classList.toggle('hidden', !st.length); tb.style.gridTemplateRows = 'repeat(' + Math.max(1, Math.ceil(Math.min(16, st.length) / 2)) + ', auto)';
    $('qcSub').textContent = 'Thank you for playing!'; $('qCall').classList.remove('hidden');
    clearTimeout(qCallT); qCallT = setTimeout(() => $('qCall').classList.add('hidden'), st.length ? 60000 : 9000);
    if (window.PBVoice && state.settings.voice !== 0) PBVoice.say([{ chime: true }, { tts: 'Open play is finished. Thank you for playing!', rate: .9 }]);
  }
  function announceTeams() {
    if (!window.PBVoice || state.settings.voice === 0 || state.matchOver) return;
    const s = state.settings, tc = (n) => String(n || '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    const def = (n) => !String(n || '').trim() || /^TEAM [AB]$/i.test(String(n).trim());
    const pl = (t) => ((s.players || [])[t] || []).filter(Boolean).slice(0, s.mode === 'singles' ? 1 : 2);
    if (def(s.names[0]) && def(s.names[1]) && !pl(0).length && !pl(1).length) return;
    // a team name made from its players' names ("ARCHIE & NIKKA") would repeat them — then only the players are called
    const words = (x) => String(x || '').toLowerCase().split(/[^a-z0-9ñ]+/).filter((w) => w && w !== 'and');
    const fromPlayers = (t) => { const w = words(s.names[t]), pw = words(pl(t).join(' ')); return pl(t).length > 0 && w.length > 0 && w.every((x) => pw.includes(x)); };
    const side = (t) => pl(t).length && (def(s.names[t]) || fromPlayers(t)) ? pl(t).map(tc).join(', and ') : (def(s.names[t]) ? (t ? 'Team B' : 'Team A') : tc(s.names[t])) + (pl(t).length ? ', ' + pl(t).map(tc).join(' and ') : '');
    // names read slowly, one phrase at a time, so they carry across the court
    PBVoice.say([{ horn: true }, 'tag', { gap: .25 }, { tts: side(0) + '.', rate: .8 }, { gap: .15 }, { tts: 'versus.', rate: .85 }, { gap: .15 }, { tts: side(1) + '.', rate: .8 }, { gap: .2 }, { tts: 'Let\'s play!', rate: .9 }]);
  }
  function announce(ev) {
    if (!window.PBVoice || state.settings.voice === 0) return;
    PBVoice.setPack(state.settings.voicePack || 'classic');
    const V = PBVoice, call = V.callItems(E.callout(state)), gap = { gap: .3 };
    const isDef = (t) => /^TEAM [AB]$/i.test(String(state.settings.names[t] || '').trim()) || !String(state.settings.names[t] || '').trim();
    let items = null;
    switch (ev.type) {
      case 'point': case 'undo': case 'server': items = state.gameOver || state.matchOver || state.playForServe ? null : [{ pop: true }, { gap: 1.5 }].concat(call); break;
      case 'sideout': items = [{ pop: true }, { gap: 1.5 }, 'sideout', gap].concat(call); break;
      case 'second': items = [{ pop: true }, { gap: 1.5 }, 'second', gap].concat(call); break;
      case 'pfsStart': items = ['pfs']; break;
      case 'toss': items = ['toss', gap].concat(isDef(ev.team) ? [ev.team ? 'sf_b' : 'sf_a'] : [nameItem(ev.team), 'servesfirst'], [gap], call); break;
      case 'timeout': items = isDef(ev.team) ? [ev.team ? 'to_b' : 'to_a'] : ['timeout', nameItem(ev.team)]; break;
      case 'timein': items = ['timein', gap].concat(call); break;
      case 'pfs': items = (isDef(ev.team) ? [ev.team ? 'sf_b' : 'sf_a'] : [nameItem(ev.team), 'servesfirst']).concat([gap], call); break;
      case 'newgame': items = [state.gameNo >= 2 && state.gameNo <= 5 ? 'g' + state.gameNo : 'game', gap].concat(call); break;
      case 'game': case 'match': {
        const g = state.gameLog[state.gameLog.length - 1] || { a: 0, b: 0 };
        const ws = ev.team ? g.b : g.a, ls = ev.team ? g.a : g.b;
        const who = isDef(ev.team) ? [(ev.type === 'match' ? 'wm_' : 'wg_') + (ev.team ? 'b' : 'a')] : [nameItem(ev.team), ev.type === 'match' ? 'winsmatch' : 'winsgame'];
        items = (ev.type === 'match' ? [{ ding: true }, 'match'] : ['game']).concat([gap], who, [gap], V.callItems(ws + '-' + ls), ev.type === 'match' ? [{ gap: .35 }, 'tag'] : []);
        break;
      }
    }
    // "Game point!" / "Match point!" after the score call
    if (items && items.length && /^(point|sideout|second|timein|server|toss|pfs)$/.test(ev.type)) {
      const gp = E.pointFor(state); if (gp) items = items.concat([{ gap: .25 }, gp.kind === 'match' ? 'mp' : 'gp']);
    }
    if (items && items.length) V.say(items);
  }
  // Browsers only play sound after a tap/click on the page: show a chip until the voice is unlocked
  function updateSoundChip() {
    const c = $('soundChip'); if (!c) return;
    const need = window.PBVoice && PBVoice.supported && state.settings.voice !== 0 && !PBVoice.ready();
    c.classList.toggle('hidden', !need);
  }
  if ($('soundChip')) {
    $('soundChip').onclick = () => { if (window.PBVoice) { PBVoice.unlock(); setTimeout(() => { PBVoice.say(PBVoice.callItems(E.callout(state))); updateSoundChip(); }, 150); } };
    if (window.PBVoice) { PBVoice.setPack((state && state.settings && state.settings.voicePack) || 'classic'); PBVoice.load(); PBVoice.onState(updateSoundChip); }
    setInterval(updateSoundChip, 2000); setTimeout(updateSoundChip, 300);
  }

  // Timeout: a big 60-second countdown on the board; time-in happens by itself when it runs out
  function renderTimeout() {
    const o = $('toOverlay'); if (!o) return;
    const to = state.timeout && !state.gameOver && !state.matchOver ? state.timeout : null;
    o.classList.toggle('hidden', !to);
    if (!to) return;
    const s = state.settings, sec = Math.max(0, Math.ceil((to.until - Date.now()) / 1000));
    $('toName').textContent = s.names[to.team]; $('toName').style.color = s.colors[to.team];
    $('toClock').textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
    $('toClock').classList.toggle('low', sec <= 10);
    $('toCounts').textContent = 'Timeouts left · ' + s.names[0] + ' ' + state.timeouts[0] + ' · ' + s.names[1] + ' ' + state.timeouts[1];
    if (sec <= 0 && !renderTimeout.ending) { renderTimeout.ending = true; setTimeout(() => { renderTimeout.ending = false; if (state.timeout && state.timeout.until <= Date.now()) act({ a: 'timein' }); }, 300); }
  }
  setInterval(renderTimeout, 250);

  // Big score call (e.g. 4-2-1) shown for a few seconds after every rally, readable on laptops and tablets
  let flashT;
  function callFlash(label, color) {
    const f = $('callFlash'); if (!f) return;
    $('cfLabel').textContent = label; $('cfLabel').style.color = color || 'var(--ball)';
    $('cfLabel').classList.toggle('hidden', !label);
    $('cfCall').innerHTML = seg(E.callout(state));
    f.classList.remove('show'); void f.offsetWidth; f.classList.add('show');
    clearTimeout(flashT); flashT = setTimeout(() => f.classList.remove('show'), 3000);
  }
  let toastT;
  function toast(text, color) {
    const t = $('toast');
    t.textContent = text; t.style.color = color || 'var(--ball)';
    // long messages (e.g. "KONG SMASHERS SERVES FIRST") shrink to fit the screen width
    t.style.fontSize = '';
    const maxW = window.innerWidth * 0.92, w = t.scrollWidth;
    if (w > maxW) t.style.fontSize = (parseFloat(getComputedStyle(t).fontSize) * maxW / w).toFixed(1) + 'px';
    t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1700);
  }

  /* ---------- Access (Google sign-in + day pass) ---------- */
  const AUTH = PBAuth.enabled;
  let license = store.get('aopb.license', null); // {until, name, email}
  const verified = new Set();                     // remote ids that signed in this session
  function licensed() { return !AUTH || (license && new Date(license.until).getTime() > Date.now()); }
  function hhmm(d) { const t = new Date(d); const far = t - Date.now() > 20 * 3600e3; return (far ? t.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' : '') + t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }

  function setPairMsg(text, kind) {
    const el = $('pairStatus'); if (!el) return;
    el.textContent = text || ''; el.className = 'pair-status' + (kind ? ' ' + kind : '');
  }

  function showDenied(title, body) {
    $('deniedTitle').textContent = title; $('deniedBody').textContent = body;
    $('deniedOverlay').classList.remove('hidden');
    showPair(true);   // the QR page sits underneath, so the board is ready for the next scan
    clearTimeout(showDenied.t);
    showDenied.t = setTimeout(() => {   // short notice, then back to the QR page
      $('deniedOverlay').classList.add('hidden');
      if (!licensed()) { showPair(true); setPairMsg('No scoring time yet? Support DinkyKong on your phone, then scan again'); }
    }, 5000);
  }

  async function onRemoteMessage(msg, reply, id) {
    if (msg.t === 'release') { restartBoard('exit'); return; }   // remote signed out / exited the scoreboard
    if (msg.t === 'rtt') { reply(msg); return; }   // connection-quality probe from the phone
    if (msg.t === 'club') {   // club logo / colour / sponsor from the signed-in phone (LIVE pass or free trial)
      if (!clubAllowed() || (AUTH && !verified.has(id))) { reply({ t: 'clubdenied' }); return; }
      clubBrand = msg.brand && msg.brand.on ? cleanClub(msg.brand) : null;
      if (clubBrand) store.set('aopb.clubBrand', clubBrand); else store.del('aopb.clubBrand');
      applyClub(); reply({ t: 'clubok', on: !!clubBrand }); return;
    }
    if (msg.t === 'opNext') { if (AUTH && !verified.has(id)) return; opNext(reply); return; }
    if (msg.t === 'rank') {   // ranked game: one join QR per player spot until that player has joined
      if (AUTH && !verified.has(id)) return;
      rankUI = msg.off ? null : { code: String(msg.code || '').replace(/[^A-Z0-9]/gi, '').slice(0, 6).toUpperCase(), mode: msg.mode === 'S' ? 'S' : 'D', slots: msg.slots || {}, over: !!msg.over };
      renderRank(); return;
    }
    if (msg.t !== 'auth') return;
    if (!AUTH) { verified.add(id); reply({ t: 'authok', free: true, brand: true }); return; }
    if (msg.offline !== undefined) {   // phone linked with no internet: use the pass it saved the last time it was online
      const p = msg.offline, now = Date.now(), pu = p && p.until ? new Date(p.until).getTime() : 0;
      const own = license && new Date(license.until).getTime() > now ? license : null;
      if (pu > now || own) {
        const L = pu > now ? { until: new Date(pu).toISOString(), name: p.name || '', email: p.email || '', brand: !!p.brand } : own;
        license = Object.assign({}, L, { offline: true }); store.set('aopb.license', license); verified.add(id);
        reply({ t: 'authok', until: license.until, name: license.name, email: license.email, brand: !!license.brand, offline: true });
        $('deniedOverlay').classList.add('hidden'); setPairMsg(''); showPair(false);
        toast('WELCOME ' + String(license.name || license.email || '').split(' ')[0].toUpperCase() + ' · OFFLINE');
        renderLicense();
      } else {
        reply({ t: 'denied', reason: 'OFFLINE_NO_PASS', email: p && p.email });
        showDenied('No saved pass', 'This phone has no active pass saved. Connect it to the internet once and open the scoreboard with your pass, then offline play works until the pass ends.');
        setPairMsg('Denied: no saved pass on this phone', 'bad');
      }
      return;
    }
    setPairMsg('Checking account…');
    let res;
    try { res = await PBAuth.verifyToken(msg.token, { device: msg.device, recheck: !!msg.silent }); }
    catch (e) { res = { ok: false, reason: 'ERROR' }; }
    if (msg.silent) {   // periodic re-check: keep playing quietly, or end the pass if the owner undid the approval
      if (res.ok) {
        if (res.until) { license = { until: res.until, name: res.name || '', email: res.email || '', brand: !!res.brand }; store.set('aopb.license', license); renderLicense(); }
        reply({ t: 'authok', silent: true, until: res.until, brand: !!res.brand });
      } else if (res.reason === 'NO_CREDITS') {
        verified.delete(id);
        if (!verified.size) { license = null; clearClub(); store.del('aopb.license'); renderLicense(); }
        reply({ t: 'denied', reason: res.reason, email: res.email });
        showDenied('Pass ended', 'The scoring time on ' + (res.email || 'this account') + ' was changed by the owner. Support DinkyKong on your phone to keep playing.');
      } else if (res.reason === 'OTHER_DEVICE') {   // the account was signed in on another phone since: this phone is signed out quietly
        verified.delete(id);
        if (!verified.size) { license = null; clearClub(); store.del('aopb.license'); renderLicense(); showPair(true); setPairMsg('Scan to sign in'); }
        reply({ t: 'denied', reason: 'MOVED', email: res.email });
      }
      return;
    }
    if (res.ok) {
      // Takeover: whoever scans and signs in now owns the scoreboard. Every other phone is signed out
      // (no more "locked to another phone"). A different player also gets a fresh match.
      const prev = license && license.email, newPlayer = !!(prev && res.email && prev !== res.email);
      const others = [...verified].some((v) => v !== id);
      if (others || newPlayer) { try { link && link.broadcastMsg({ t: 'takeover', device: msg.device, name: res.name || res.email || '', same: !newPlayer }); } catch (e) {} }
      verified.clear();
      if (newPlayer) { clearClub(); rankUI = null; renderRank(); state = E.newMatch(); save(); render(); }
      verified.add(id);
      if (res.until) { license = { until: res.until, name: res.name || '', email: res.email || '', brand: !!res.brand }; store.set('aopb.license', license); }
      reply({ t: 'authok', until: license && license.until, name: res.name, email: res.email, credits: res.credits, brand: !!res.brand });
      $('deniedOverlay').classList.add('hidden');
      setPairMsg('');
      showPair(false);
      toast('WELCOME ' + String(res.name || res.email || '').split(' ')[0].toUpperCase());
      renderLicense();
    } else {
      reply({ t: 'denied', reason: res.reason, email: res.email });
      const who = res.email ? res.email : 'this account';
      if (res.reason === 'NO_CREDITS') { showDenied('Access denied', 'No scoring time on ' + who + '. Support the DinkyKong fund on your phone to unlock time, then scan again.'); setPairMsg('Denied: no pass on ' + who, 'bad'); }
      else if (res.reason === 'OTHER_DEVICE') { showDenied('Access denied', who + ' is locked to another phone. Passes cannot be shared.'); setPairMsg('Denied: account locked to another phone', 'bad'); }
      else if (res.reason === 'NOT_SIGNED_IN') setPairMsg('Phone connected · waiting for Google sign-in');
      else setPairMsg('Choose a pass on your phone to start');
    }
  }

  // QR screen: who is signed in on this scoreboard right now, with a way to hand it to someone else
  function renderPairUser() {
    const box = $('pairUser'); if (!box) return;
    const on = AUTH && licensed() && license;
    box.classList.toggle('hidden', !on);
    $('pairTitle').textContent = on ? 'Scan to sign in · the current player is signed out' : (AUTH ? 'Scan to sign in and start scoring' : 'Scan to use your phone as the remote');
    if (!on) return;
    const nm = license.name || (license.email ? license.email.split('@')[0] : 'Signed-in player');
    $('puName').textContent = nm;
    const n = link ? link.remotes : 0;
    $('puPass').textContent = (license.email && license.name ? license.email + ' · ' : '') + 'Pass until ' + hhmm(license.until) + (n ? ' · ' + n + (n === 1 ? ' phone' : ' phones') : '');
  }
  function newUser() {
    const nm = (license && (license.name || license.email)) || 'the current player';
    if (!window.confirm('Connect a new user? ' + nm + ' will be signed out of this scoreboard and the score resets. Their pass time stays on their account.')) return;
    try { if (link) link.broadcastMsg({ t: 'reset' }); } catch (e) {}
    store.del('aopb.license'); license = null; clearClub(); verified.clear();
    state = E.newMatch(); save(); render();
    renderLicense();
    setTimeout(() => { rotateCode(); setPairMsg('Ready for a new user · scan to sign in'); }, 400);   // let remotes get the reset first
  }
  $('puNew').onclick = newUser;
  $('userChip').onclick = newUser;

  /* Club branding: logo + name top left, club colour, sponsor banner at the bottom. Part of the LIVE pass. */
  let clubBrand = store.get('aopb.clubBrand', null);
  function clubAllowed() { return !AUTH || !!(licensed() && license && license.brand); }
  const okImg = (u) => typeof u === 'string' && /^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(u) && u.length < 400000 ? u : '';
  function cleanClub(b) {
    return { on: true, name: String(b.name || '').slice(0, 24), logo: okImg(b.logo), accent: /^#[0-9a-f]{6}$/i.test(b.accent || '') ? b.accent : '',
      sponsor: String(b.sponsor || '').slice(0, 40), sponsorLogo: okImg(b.sponsorLogo) };
  }
  function clearClub() { clubBrand = null; try { store.del('aopb.clubBrand'); } catch (e) {} if (typeof applyClub === 'function') applyClub(); }
  function applyClub() {
    const b = clubAllowed() ? clubBrand : null, d = $('display'); if (!d || !$('clubId')) return;
    d.classList.toggle('club', !!b);
    if (b && b.accent) d.style.setProperty('--club', b.accent); else d.style.removeProperty('--club');
    $('clubId').classList.toggle('hidden', !(b && (b.logo || b.name)));
    $('clubLogo').src = (b && b.logo) || ''; $('clubNameTxt').textContent = (b && b.name) || '';
    const sp = !!(b && (b.sponsor || b.sponsorLogo));
    $('sponsor').classList.toggle('hidden', !sp);
    $('sponsorImg').src = (b && b.sponsorLogo) || ''; $('sponsorTxt').textContent = (b && b.sponsor) || '';
  }
  function renderLicense() {
    applyClub();
    const el = $('passChip'); if (!el) return;
    if (!AUTH) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    if (licensed()) { el.classList.add('ok'); $('passTxt').textContent = 'Pass · ' + hhmm(license.until); }
    else { el.classList.remove('ok'); $('passTxt').textContent = 'Sign-in needed'; }
    renderPairUser();
    $('userChip').classList.toggle('hidden', !licensed());
  }

  // Every 5 minutes ask signed-in remotes to re-check their pass (picks up an approval the owner undid)
  setInterval(() => { if (AUTH && link && verified.size) link.broadcastMsg({ t: 'recheck' }); }, 5 * 60 * 1000);

  // Pass expiry: lock the board and ask remotes to sign in again (another credit is used).
  setInterval(() => {
    if (AUTH && license && !licensed()) {
      license = null; clearClub(); store.del('aopb.license'); verified.clear();
      if (link) link.broadcastMsg({ t: 'reauth' });
      showPair(true); setPairMsg('Pass ended · scan to continue');
    }
    renderLicense();
  }, 20000);

  function remoteAct(action, reply, id) {
    if (AUTH && !(licensed() && verified.has(id))) { reply({ t: licensed() ? 'needauth' : 'reauth' }); return; }
    act(action);
  }

  function refCall(w) {
    if (!/^(out|point|kitchen)$/.test(w || '')) return;
    toast(w.toUpperCase() + '!');
    if (window.PBVoice && state.settings.voice !== 0) { PBVoice.setPack(state.settings.voicePack || 'classic'); PBVoice.say(['call_' + w]); }
  }
  /* ---------- Actions ---------- */
  function act(action) {
    if (!licensed()) { toast('SCAN TO SIGN IN'); showPair(true); return; }
    // referee call buttons: OUT / POINT / KITCHEN are spoken (and flashed), the score does not change
    if (action && action.a === 'call') { refCall(action.w); return; }
    if (action && action.a === 'rally' && action.side != null) action = { a: 'rally', team: sideTeam(action.side) };
    state = E.apply(state, action);
    // phones get the new score first (lowest latency); the board then saves and redraws
    if (link) link.broadcast(E.publicState(state));
    save(); render();
    if (action && (action.a === 'q_next' || action.a === 'q_end') && state.lastEvent && state.lastEvent.type === 'qdone' && state.queue && !state.queue.on) { queueDone(); if (link) link.broadcast(E.publicState(state)); }
    // new announcer voice chosen on the phone: switch now and let the venue hear it
    if (action && action.a === 'voice' && action.pack && window.PBVoice && state.settings.voice !== 0) {
      PBVoice.setPack(action.pack);
      PBVoice.load().then(() => PBVoice.say(['sideout', { gap: .25 }].concat(PBVoice.callItems(E.callout(state)))));
    }
  }

  /* ---------- QR / pairing ---------- */
  function drawQr() {
    const url = remoteUrl();
    $('codeBig').textContent = code; $('codeMini').textContent = code; $('urlBig').textContent = url;
    if (typeof qrcode === 'undefined') {
      $('qrBig').innerHTML = '<div style="width:30vh;height:30vh;display:grid;place-items:center;color:#0b1228;font:600 2vh Josefin Sans, sans-serif;text-align:center;line-height:1.4;padding:2vh">QR unavailable offline<br>use the code</div>';
      $('qrMini').innerHTML = '';
      return;
    }
    const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
    const img = '<img alt="QR code to open the remote" src="' + qr.createDataURL(10, 0) + '">';
    $('qrBig').innerHTML = img; $('qrMini').innerHTML = img;
  }

  function showPair(show) {
    $('pairOverlay').classList.toggle('hidden', !show);
    if (show) renderPairUser();
    if (show) setTimeout(() => $('pairClose').focus(), 50);
    updateMini();
  }
  function updateMini() {
    const pairOpen = !$('pairOverlay').classList.contains('hidden');
    $('miniQr').classList.toggle('hidden', pairOpen || !link || (link.remotes > 0 && licensed()));
    if (pairOpen) renderPairUser();
  }

  // Connection Status chip: Online when this board reaches the internet, otherwise Offline (phones can still link over the hotspot)
  function renderConnStatus(st) {
    const el = $('connChip'), txt = $('connTxt');
    if (!el || !txt || !st) return;
    const on = st.connection === 'online';
    el.classList.toggle('ok', on); el.classList.toggle('warn', !on);
    txt.textContent = 'Connection Status: ' + (on ? 'Online' : 'Offline');
  }
  function setLinkStatus(st) {
    renderConnStatus(st);
    const chip = $('linkChip'), txt = $('linkTxt');
    chip.classList.remove('ok', 'warn');
    const n = st.remotes || 0;
    if (st.state === 'online') {
      chip.classList.add(n ? 'ok' : 'warn');
      txt.textContent = n ? n + (n === 1 ? ' remote' : ' remotes') : 'Code ' + code;
      if (st.joined) used = true;
      if (st.joined && AUTH && !licensed()) setPairMsg('Phone connected · waiting for Google sign-in');
      else if (st.joined && !everPaired) { everPaired = true; showPair(false); toast('REMOTE CONNECTED'); }
      else if (st.joined) toast('REMOTE CONNECTED');
    } else if (st.state === 'nolib') { chip.classList.add('warn'); txt.textContent = 'Offline · keys only'; }
    else if (st.state === 'newcode') { rotateCode(); return; }
    else { chip.classList.add('warn'); txt.textContent = st.state === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'; }
    updateMini();
  }

  function startLink() {
    if (link) link.destroy();
    link = PBLink.host({
      code,
      getState: () => E.publicState(state),
      onAction: remoteAct,
      onMessage: onRemoteMessage,
      onStatus: setLinkStatus
    });
  }

  /* ---------- Offline link: phone hotspot + QR handshake (no internet) ---------- */
  let off = null, offStream = null, offRaf = 0, offDetector = null;
  function offStatus(t, kind) { const el = $('offStatus'); el.textContent = t || ''; el.className = 'off-status' + (kind ? ' ' + kind : ''); }
  function offStopCam() { cancelAnimationFrame(offRaf); offRaf = 0; if (offStream) offStream.getTracks().forEach((t) => t.stop()); offStream = null; }
  async function offStart() {
    if (off) { off.close(); off = null; }
    $('offQr').innerHTML = '<span>Preparing…</span>'; offStatus('Starting the camera…');
    // camera first: it is needed for step 2, and while it runs the browser shares the real hotspot address
    try { offStream = offStream || await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } }, audio: false }); }
    catch (e) { offStream = null; offStatus('Camera blocked or missing. Allow the camera for this site — the laptop must read the phone’s QR code.', 'bad'); }
    if (offStream) { const v = $('offVideo'); v.srcObject = offStream; v.play().catch(() => {}); }
    try {
      await Promise.allSettled([typeof qrcode === 'undefined' ? loadScript(LIBS.qr) : 0, ('BarcodeDetector' in window) || typeof jsQR !== 'undefined' ? 0 : loadScript(LIBS.jsqr)]);
      off = await PBLink.offlineOffer();
      if (typeof qrcode === 'undefined') { $('offQr').innerHTML = '<span>QR maker not saved on this laptop yet. Open the app once with internet.</span>'; return; }
      const qr = qrcode(0, 'L'); qr.addData(off.text); qr.make();
      $('offQr').innerHTML = '<img alt="Offline link code" src="' + qr.createDataURL(9, 4) + '">';
      if (offStream) offStatus('Step 1: scan this with the phone · Step 2: show the phone’s code to the camera');
      offScan();
    } catch (e) { offStatus('Could not start the offline link on this browser.', 'bad'); }
  }
  function offScan() {
    if (!offStream) return;
    if (!offDetector && 'BarcodeDetector' in window) { try { offDetector = new BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { offDetector = null; } }
    const v = $('offVideo'), cv = $('offCanvas'), ctx = cv.getContext('2d', { willReadFrequently: true });
    let busy = false;
    const tick = async () => {
      if (!offStream || !off) return;
      if (!busy && v.readyState >= 2) {
        busy = true;
        try {
          let text = '';
          if (offDetector) { const r = await offDetector.detect(v); if (r && r[0]) text = r[0].rawValue; }
          else if (typeof jsQR !== 'undefined') {
            const w = v.videoWidth, h = v.videoHeight, k = Math.min(1, 900 / Math.max(w, h));
            cv.width = w * k; cv.height = h * k; ctx.drawImage(v, 0, 0, cv.width, cv.height);
            const img = ctx.getImageData(0, 0, cv.width, cv.height); const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
            if (r) text = r.data;
          }
          if (PBLink.isAnswer(text)) { offAccept(text); return; }
          if (text && PBLink.isOffer(text)) offStatus('That is this laptop’s own code — show the code on the PHONE to the camera.');
        } catch (e) {}
        busy = false;
      }
      offRaf = requestAnimationFrame(tick);
    };
    offRaf = requestAnimationFrame(tick);
  }
  async function offAccept(text) {
    const o = off; if (!o) return;
    offStatus('Phone found · linking over the hotspot…');
    try {
      const dc = await o.accept(text);
      if (!link) startLink();
      link.attach(dc); off = null;
      offStatus('Phone linked offline ✓', 'ok'); toast('PHONE LINKED · OFFLINE');
      setTimeout(() => { if (!off) { offStopCam(); $('offOverlay').classList.add('hidden'); } }, 1200);
    } catch (e) {
      offStatus(e && e.message === 'timeout'
        ? 'The phone answered, but the link did not open. Both devices must be on the same hotspot. Turn the hotspot off and on, then tap New offline code.'
        : 'Could not reach the phone. Check that this laptop is connected to the phone’s hotspot, then tap New offline code.', 'bad');
      off = null; o.close();
    }
  }
  $('pairOffline').onclick = () => { $('offOverlay').classList.remove('hidden'); offStart(); };
  $('offAgain').onclick = () => offStart();
  $('offClose').onclick = () => { $('offOverlay').classList.add('hidden'); offStopCam(); if (off) { off.close(); off = null; } if (link && link.remotes > 0 && licensed()) showPair(false); };

  function rotateCode() {
    code = PBLink.makeCode(); store.set('aopb.code', code);
    drawQr(); startLink(); showPair(true);
  }

  /* ---------- Live "who's online" status for the lobby / QR screen ---------- */
  let liveHandle = null;
  const boardLive = () => !!(link && link.remotes > 0 && licensed());
  PBAuth.live('b-' + Math.random().toString(36).slice(2, 10), { r: 'board', live: false }, (s) => {
    ['lobbyStats', 'pairStats'].forEach((id) => { const el = $(id); if (!el) return; el.innerHTML = PBCommon.liveText(s); el.classList.remove('hidden'); });
  }).then((h) => { liveHandle = h; }).catch(() => {});
  let lastLive = false;
  setInterval(() => { const v = boardLive(); if (liveHandle && v !== lastLive) { lastLive = v; liveHandle.update({ r: 'board', live: v }); } }, 5000);

  /* ---------- Restart for the next players ---------- */
  // When the remote signs out or exits, or no remote is connected for 3 minutes, the board resets:
  // new code, fresh match, pass cleared, back to the splash + lobby, then a new QR.
  const IDLE_MS = 3 * 60 * 1000;
  let used = false, restarting = false, aloneSince = 0;
  function restartBoard(reason) {
    if (restarting) return; restarting = true;
    try { if (link) link.broadcastMsg({ t: 'reset' }); } catch (e) {}
    store.del('aopb.license'); license = null; clearClub(); verified.clear();
    store.set('aopb.state', E.newMatch());
    store.set('aopb.code', PBLink.makeCode());
    $('byeTitle').textContent = reason === 'idle' ? 'Scoreboard is free' : 'Thanks for playing!';
    $('byeBody').textContent = reason === 'idle' ? 'No remote connected for 3 minutes · restarting for the next players…' : 'Remote signed out · restarting for the next players…';
    $('idleBanner').classList.add('hidden');
    $('byeOverlay').classList.remove('hidden');
    setTimeout(() => { try { if (link) link.destroy(); } catch (e) {} location.replace('./'); }, 3000);
  }
  setInterval(() => {
    const n = link ? link.remotes : 0;
    const banner = $('idleBanner');
    if (!used || restarting || n > 0) { aloneSince = 0; banner.classList.add('hidden'); return; }
    if (!aloneSince) aloneSince = Date.now();
    const left = IDLE_MS - (Date.now() - aloneSince);
    if (left <= 0) { restartBoard('idle'); return; }
    const sec = Math.ceil(left / 1000);
    banner.textContent = 'No remote connected · scoreboard restarts in ' + Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
    banner.classList.remove('hidden');
  }, 1000);

  /* ---------- Fullscreen / UI ---------- */
  function fullscreen() {
    const d = document.documentElement;
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
      (d.requestFullscreen || d.webkitRequestFullscreen || function () {}).call(d);
    } else {
      (document.exitFullscreen || document.webkitExitFullscreen || function () {}).call(document);
    }
    keepAwake();
  }
  $('fsBtn').innerHTML = ICON.full;
  $('fsBtn').onclick = fullscreen;
  $('pairFs').onclick = fullscreen;
  $('linkChip').onclick = () => showPair(true);
  $('miniQr').onclick = () => showPair(true);
  $('pairClose').onclick = () => { showPair(false); keepAwake(); };
  $('pairNew').onclick = () => { if (confirmNew()) rotateCode(); };
  function confirmNew() { return !link || link.remotes === 0 || window.confirm('Generate a new code? Connected remotes will need to rescan.'); }

  // Hide cursor when idle (TV look)
  let idleT;
  document.addEventListener('mousemove', () => {
    $('display').classList.remove('hide-cursor'); clearTimeout(idleT);
    idleT = setTimeout(() => $('display').classList.add('hide-cursor'), 2500);
  });

  // Keyboard / TV-remote control
  document.addEventListener('keydown', (e) => {
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if (!$('chooser').classList.contains('hidden')) return;
    const k = e.key;
    const pairOpen = !$('pairOverlay').classList.contains('hidden');
    if (pairOpen && (k === 'Escape' || k === 'Backspace')) { showPair(false); e.preventDefault(); return; }
    if (pairOpen) return; // let Enter activate focused button
    // Bluetooth presenter clickers send Page Up / Page Down (and "b" or "." for their third button)
    if (k === 'PageUp') { act({ a: 'rally', side: 0 }); e.preventDefault(); return; }
    if (k === 'PageDown') { act({ a: 'rally', side: 1 }); e.preventDefault(); return; }
    if (k === 'b' || k === 'B' || k === '.') { act({ a: 'undo' }); e.preventDefault(); return; }
    if (k === 'ArrowLeft' || k === 'a' || k === 'A' || k === '1') { act({ a: 'rally', side: 0 }); e.preventDefault(); }
    else if (k === 'ArrowRight' || k === 'l' || k === 'L' || k === '2') { act({ a: 'rally', side: 1 }); e.preventDefault(); }
    else if (k === 'u' || k === 'U' || k === 'z' || k === 'Backspace' || k === 'ArrowDown') { act({ a: 'undo' }); e.preventDefault(); }
    else if (k === 's' || k === 'S') act({ a: 'swap' });
    else if (k === 'q' || k === 'Q' || k === 'ArrowUp') { showPair(true); e.preventDefault(); }
    else if (k === 'f' || k === 'F') fullscreen();
    else if (k === 'n' || k === 'N' || k === 'Enter') {
      if (state.matchOver) act(state.queue && state.queue.on ? { a: 'q_next' } : { a: 'new' });
      else if (state.gameOver) act({ a: 'next' });
    }
  });

  // Touch scoring bar (tablets and phones): same actions as the keys, so scoring continues with no internet
  (function touchBar() {
    const bar = $('touchBar'); if (!bar) return;
    if (navigator.maxTouchPoints > 0 || 'ontouchstart' in window) document.documentElement.classList.add('touch');
    const run = {
      l: () => act({ a: 'rally', side: 0 }),
      r: () => act({ a: 'rally', side: 1 }),
      u: () => act({ a: 'undo' }),
      s: () => act({ a: 'swap' }),
      q: () => showPair(true),
      n: () => {
        if (state.matchOver) act(state.queue && state.queue.on ? { a: 'q_next' } : { a: 'new' });
        else if (state.gameOver) act({ a: 'next' });
      }
    };
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-k]'); if (!b) return;
      const fn = run[b.dataset.k]; if (fn) fn();
    });
  })();

  // Bluetooth / USB game controller: works with no internet at all
  //   LB or D-pad left = left team · RB or D-pad right = right team · B = undo · Start/A = next game / new match
  (function gamepad() {
    if (!('getGamepads' in navigator)) return;
    const prev = {}; let on = false;
    const MAP = { 4: () => act({ a: 'rally', side: 0 }), 14: () => act({ a: 'rally', side: 0 }), 5: () => act({ a: 'rally', side: 1 }), 15: () => act({ a: 'rally', side: 1 }),
      1: () => act({ a: 'undo' }), 9: () => { if (state.matchOver) act({ a: 'new' }); else if (state.gameOver) act({ a: 'next' }); },
      0: () => { if (state.matchOver) act({ a: 'new' }); else if (state.gameOver) act({ a: 'next' }); } };
    function poll() {
      const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
      pads.forEach((p) => p.buttons.forEach((b, i) => {
        const key = p.index + ':' + i, down = b.pressed || b.value > .6;
        if (down && !prev[key] && MAP[i] && $('chooser').classList.contains('hidden') && $('pairOverlay').classList.contains('hidden')) MAP[i]();
        prev[key] = down;
      }));
      if (on) requestAnimationFrame(poll);
    }
    window.addEventListener('gamepadconnected', () => { toast('CONTROLLER CONNECTED'); if (!on) { on = true; requestAnimationFrame(poll); } });
    window.addEventListener('gamepaddisconnected', () => { if (![...navigator.getGamepads()].some(Boolean)) on = false; });
  })();

  // Keep in sync if another tab on this device changes state
  window.addEventListener('storage', (e) => {
    if (e.key === 'aopb.state' && e.newValue) { try { state = E.ensure(JSON.parse(e.newValue)); render(); } catch (err) {} }
  });

  /* ---------- Device role chooser (Scoreboard is the default) ---------- */
  (function chooser() {
    const q = new URLSearchParams(location.search);
    const el = $('chooser'); let left = 30, t;
    const fromQr = /[?&](join|host)=/.test(location.search);
    // DinkyKong animation: transparent WebM (Chrome, Android, TVs); animated WebP on Safari/iOS (no WebM alpha there)
    const startAnim = () => {
      const v = $('dkVideo'); if (!v || v.tagName !== 'VIDEO') return; const ua = navigator.userAgent;
      const safari = /iP(hone|ad|od)/.test(ua) || (/Safari/.test(ua) && !/Chrome|Chromium|CriOS|Android|Edg/.test(ua));
      const webm = !!(v.canPlayType && v.canPlayType('video/webm; codecs="vp9"'));
      if (safari || !webm) { const img = new Image(); img.className = 'dk-video'; img.id = 'dkVideo'; img.alt = ''; img.src = 'icons/dk-anim.webp'; v.replaceWith(img); return; }
      v.src = 'icons/dk-anim.webm'; v.play().catch(() => {});
    };
    const stopAnim = () => { const v = $('dkVideo'); if (v && v.pause) { v.pause(); v.removeAttribute('src'); v.load(); } };
    const pickDisplay = () => { clearInterval(t); stopAnim(); try { sessionStorage.setItem('aopb.tabRole', 'display'); } catch (e) {} try { localStorage.setItem('aopb.role', 'display'); } catch (e) {} el.classList.add('hidden'); keepAwake(); };
    $('asDisplay').onclick = pickDisplay;
    const pause = () => { clearInterval(t); $('chooserCount').textContent = ''; };
    PBCommon.installButton($('installApp'), { onHelp: (h) => { pause(); const p = $('installHelp'); p.textContent = h; p.classList.remove('hidden'); } });
    $('installApp').addEventListener('click', pause);
    $('asLive').onclick = () => { clearInterval(t); stopAnim(); location.href = 'live.html'; };
    $('asBasket').onclick = () => { clearInterval(t); stopAnim(); location.href = 'basketball.html'; };
    $('asOpen').onclick = () => { clearInterval(t); stopAnim(); location.href = 'openplay.html'; };
    if ($('asBook')) $('asBook').onclick = () => { clearInterval(t); stopAnim(); location.href = 'venue.html'; };
    if ($('asCoach')) $('asCoach').onclick = () => { clearInterval(t); stopAnim(); location.href = '/coach/'; };
    $('asRemote').onclick = () => { clearInterval(t); try { localStorage.setItem('aopb.role', 'remote'); } catch (e) {} location.href = 'remote.html?scan=1'; };
    el.addEventListener('keydown', (e) => {   // TV remote arrows move between the three choices
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { pause(); e.stopPropagation(); return; }   // typing in the community / profile
      const opts = [$('asBook'), $('asOpen'), $('asCoach'), $('asDisplay'), $('asLive'), $('asBasket')].filter((x) => x && !x.hidden); const i = Math.max(0, opts.indexOf(document.activeElement));
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') opts[Math.min(opts.length - 1, i + 1)].focus();
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') opts[Math.max(0, i - 1)].focus();
      e.stopPropagation();
    });
    // reading the feed or the profile stops the countdown to Scoreboard
    el.addEventListener('pointerdown', (e) => { if (!e.target.closest('.chooser-opt')) pause(); });
    el.addEventListener('wheel', pause, { passive: true }); el.addEventListener('touchmove', pause, { passive: true });
    // timed: first launch counts down to Scoreboard; from the "Main menu" button it waits for a choice
    const AUTO_SCOREBOARD = false;   // Home waits for a choice — no countdown to Scoreboard
    const open = (timed) => {
      if (window.matchMedia && matchMedia('(max-width: 760px)').matches) timed = false;
      if (fromQr) timed = false;   // opened from a check-in QR   // phones browse the home, they don't become a scoreboard
      clearInterval(t); el.classList.remove('hidden'); $('asDisplay').focus(); startAnim();
      if (!timed || !AUTO_SCOREBOARD) { pause(); return; }
      left = 30; $('chooserCount').textContent = 'Starting as Scoreboard in ' + left + ' s';
      t = setInterval(() => { left--; $('chooserCount').textContent = 'Starting as Scoreboard in ' + left + ' s'; if (left <= 0) pickDisplay(); }, 1000);
    };
    $('pairMenu').onclick = () => {
      if (link && link.remotes > 0 && !window.confirm('Go back to Home? The connected remote stays linked if you choose Scoreboard again.')) return;
      open(false);
    };
    $('menuChip').onclick = () => $('pairMenu').click();
    document.addEventListener('keydown', (e) => { if ((e.key === 'm' || e.key === 'M') && el.classList.contains('hidden') && !(e.target && /INPUT|TEXTAREA/.test(e.target.tagName))) $('pairMenu').click(); });
    if (q.get('role') === 'display' || q.get('c')) return;   // every launch / restart shows the lobby
    if (q.get('menu')) { history.replaceState(null, '', location.pathname); open(false); return; }   // back from the remote: wait for a choice
    setTimeout(() => open(true), document.getElementById('splash') ? 5200 : 0);
  })();

  /* ---------- Boot ---------- */
  if (AUTH) {
    $('pairTitle').textContent = 'Scan to sign in and start scoring';
    $('pairBody').textContent = 'Scan with your phone camera and continue with Google. PROMO: new players get 3 months free scoreboard + remote (sign up until May 2027). LIVE OBS is a paid pass. After the free months, a donation to the DinkyKong support fund unlocks scoring time (PHP 50 = 24 hours) on one account and one phone.';
    if (licensed()) setPairMsg('Pass active until ' + hhmm(license.until) + ' · scan to connect a phone', 'ok');
  }
  renderLicense();
  render();
  if (state && !state.matchOver && (state.score[0] + state.score[1] + state.games[0] + state.games[1] > 0 || state.gameNo > 1)) setTimeout(() => toast('MATCH RESTORED'), 5600);   // reload / crash: the match continues where it was
  drawQr();
  showPair(true);          // every refresh shows the pairing QR; it hides itself when a remote (re)connects
  keepAwake();
  Promise.allSettled([loadScript(LIBS.qr), loadScript(LIBS.peer)]).then(() => { drawQr(); startLink(); });
})();
