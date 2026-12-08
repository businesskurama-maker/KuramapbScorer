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
    match: 'fair', auto: true, hist: { p: {}, o: {} }, seed: 1, phase: 'setup', line: [], rest: [], slots: [], seq: 0, tc: 0, games: 0, startedAt: 0, endsAt: 0, endedAt: 0, log: [], on: null, gone: [], type: 'queue', tfmt: 'se', tpair: 'balanced', tour: null, tteams: null
  }, keep || {});
  let S = load() || fresh();
  // matching style and who calls the games are separate: old 'manual' sessions = fair rotation, calling off
  if (S.match === 'manual') { S.match = 'fair'; S.auto = false; }
  if (S.auto === undefined) S.auto = true;
  const undo = [];

  function load() { try { const s = JSON.parse(localStorage.getItem(KEY)); return s && s.v === 1 ? s : null; } catch (e) { return null; } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} pushSoon(); }
  function step(fn) { undo.push(JSON.stringify(S)); if (undo.length > 30) undo.shift(); fn(); save(); render(); }
  function toast(t) { const el = $('opToast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2600); }

  /* ---------- engine bridge ---------- */
  const need = () => (S.mode === 'singles' ? 2 : 4);
  const total = () => S.line.length + S.rest.length + S.slots.reduce((n, s) => n + (s ? s.group.length : 0), 0);
  const mixNow = () => (S.mode === 'singles' ? 'pairs' : S.mix === 'auto' ? (S.line.length + S.slots.reduce((n, s) => n + (s ? s.group.length : 0), 0) >= 9 ? 'mix' : 'pairs') : S.mix);
  const fake = (group, winner) => ({ queue: { kind: 'players', mix: mixNow(), line: S.line, court: group || [], tc: S.tc, seq: S.seq }, settings: { mode: S.mode }, matchOver: winner === 0 || winner === 1, winner });
  const MODE = () => S.match || 'stack';           // older saved sessions keep the paddle stack
  const STACK = () => MODE() === 'stack', MANUAL = () => S.auto === false, KOTC = () => MODE() === 'kotc';
  const reorder = () => { if (STACK()) S.line = OP.order(fake(), S.line); };
  const mopts = () => ({ mode: KOTC() || STACK() ? 'fair' : MODE(), need: need(), hist: S.hist || (S.hist = { p: {}, o: {} }), seed: S.seed || 1, pairs: S.pairs || null });
  function takeGroup(ids) {   // remove these players from the line, in this order
    const g = ids.map((id) => S.line.find((e) => e.id === id)).filter(Boolean);
    S.line = S.line.filter((e) => !ids.includes(e.id));
    return g;
  }
  function startOn(k, group) {
    S.slots[k] = { group, at: Date.now(), no: ++S.games, streak: 0 };
    if (!STACK()) PBMatch.record(S.hist || (S.hist = { p: {}, o: {} }), group);
    announce(k, group);
  }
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
      if (total() >= Math.min(MAXP, PLIM)) return;
      const e = { id: 'p' + (++S.seq), name: n, av: nextAv() }; e.ts = S.tc = Math.max(S.tc + 1, S.seq);
      S.line.push(e); have.add(n); added++;
    });
    if (late && S.phase === 'run') { reorder(); fillCourts(); }
    if (dup) toast(dup === 1 ? 'Already checked in' : dup + ' names were already checked in');
    else if (late && added) toast(added === 1 ? list[0] + ' joined the line' : added + ' players joined the line');
    return added;
  }

  // avatars: members show their profile photo; everyone else one of the 6 DK avatars
  function nextAv() { S.avn = ((S.avn || Math.floor(Math.random() * 15)) % 15) + 1; return S.avn; }
  const avUrl = (e) => (e && e.pic) || '/icons/av/av' + ((e && e.av) || (((e && e.name ? e.name.length : 0) % 15) + 1)) + '.webp';
  const face = (e, c) => '<img class="op-av' + (c ? ' ' + c : '') + '" src="' + esc(avUrl(e)) + '" alt="" loading="lazy" onerror="this.onerror=null;this.src=\'/icons/av/av1.webp\'">';
  // a guest who scanned the check-in QR and picked a name + avatar on their phone
  function addGuest(g) {
    if (!g || !g.id || (S.gone || []).indexOf('g:' + g.id) >= 0) return false;
    const all = everyone();
    const had = all.find((e) => e.gid === g.id);
    if (had) { if (had.av !== g.av || (had.pic || null) !== (g.pic || null)) { had.av = g.av; had.pic = g.pic || null; return true; } return false; }
    if (S.phase === 'done' || total() >= Math.min(MAXP, PLIM)) return false;
    const nm = clean(g.name); if (!nm) return false;
    const typed = all.find((e) => !e.mid && !e.gid && e.name === nm);
    if (typed) { typed.gid = g.id; typed.av = g.av; typed.pic = g.pic || null; return true; }
    let name = nm; let n = 2; while (all.some((e) => e.name === name)) name = (nm.slice(0, 13) + ' ' + n++).slice(0, 16);
    const e = { id: 'p' + (++S.seq), name, gid: g.id, av: g.av, pic: g.pic || null }; e.ts = S.tc = Math.max(S.tc + 1, S.seq);
    S.line.push(e);
    if (S.phase === 'run') { reorder(); fillCourts(); }
    toast(name + ' checked in');
    return true;
  }
  // a DinkyKong member who checked in by QR (or the host's own profile)
  const everyone = () => S.line.concat(S.rest, ...S.slots.map((s) => (s ? s.group : [])));
  function addMember(p) {
    if (!p || !p.id || (S.gone || []).indexOf(p.id) >= 0) return false;
    const all = everyone();
    if (all.some((e) => e.mid === p.id)) { let ch = false; all.forEach((e) => { if (e.mid === p.id) { e.rt = S.mode === 'singles' ? p.rs : p.rd; if (p.avatar && e.pic !== p.avatar) { e.pic = p.avatar; ch = true; } } }); return ch; }
    if (S.phase === 'done' || total() >= Math.min(MAXP, PLIM)) return false;
    const nm = clean(p.name || p.handle);
    const guest = all.find((e) => !e.mid && e.name === nm);
    if (guest) { guest.mid = p.id; guest.rt = S.mode === 'singles' ? p.rs : p.rd; if (p.avatar) guest.pic = p.avatar; return true; }
    let name = nm; let n = 2; while (all.some((e) => e.name === name)) name = (nm.slice(0, 13) + ' ' + n++).slice(0, 16);
    const e = { id: 'p' + (++S.seq), name, mid: p.id, rt: S.mode === 'singles' ? p.rs : p.rd, pic: p.avatar || null, av: p.avatar ? null : nextAv() }; e.ts = S.tc = Math.max(S.tc + 1, S.seq);
    S.line.push(e);
    if (S.phase === 'run') { reorder(); fillCourts(); }
    toast(name + ' checked in');
    return true;
  }
  function forget(e) { if (e && e.gid) S.gone = (S.gone || []).concat('g:' + e.gid); if (e && e.mid) { S.gone = (S.gone || []).concat(e.mid); if (S.on) PBRank.remove(S.on.id, S.on.secret, e.mid).catch(() => {}); } }

  // call the next game onto court k (front of the line = the next balanced game)
  function callTo(k) {
    if (isTour()) return tCall(k);
    if (over() || S.line.length < need()) { S.slots[k] = null; return false; }
    if (STACK()) { const group = S.line.splice(0, need()); startOn(k, group); reorder(); return true; }
    const p = PBMatch.pick(S.line, mopts()); if (!p) return false;
    S.seed = (S.seed || 1) + 1;
    startOn(k, takeGroup(p.ids));
    return true;
  }
  function setAuto(on) { step(() => { S.auto = !!on; if (on && S.phase === 'run') fillCourts(); }); toast(on ? 'Auto-call on: free courts get the next game right away' : 'Auto-call off: you call or pick each game'); }
  function fillCourts() { if (isTour()) { tFill(); return; } if (MANUAL()) return; for (let k = 0; k < S.courts; k++) if (!S.slots[k]) callTo(k); }

  // a game on court k ended: everyone goes back to the stack (winners first), then the next game is called there
  function finish(k, winner, sa, sb) {
    if (isTour()) { tFinish(k, winner, sa, sb); return; }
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
    if (STACK()) S.line = OP.order(fake(), OP.rested(S.line).concat(back));
    else if (KOTC() && (winner === 0 || winner === 1) && (slot.streak || 0) < 2 && !over() && S.line.length >= need() / 2) {
      // winners stay on (up to 3 wins in a row); the losers go to the back, the next challengers come on
      const h = need() / 2, wIds = sides(slot.group)[winner].map((e) => e.id);
      const stay = back.filter((e) => wIds.includes(e.id)), off = back.filter((e) => !wIds.includes(e.id));
      S.line = OP.rested(S.line).concat(off);
      const ch = PBMatch.priority(S.line.filter((e) => !off.includes(e))).slice(0, h);
      if (ch.length === h) {
        const ids = ch.map((e) => e.id); S.line = S.line.filter((e) => !ids.includes(e.id));
        const group = stay.concat(ch), st2 = (slot.streak || 0) + 1;
        startOn(k, group); S.slots[k].streak = st2;
        if (over() && S.slots.every((s) => !s)) endSession();
        setTimeout(syncRanks, 50); return;
      }
      S.line = S.line.concat(stay);
    } else S.line = OP.rested(S.line).concat(back);
    S.slots[k] = null;
    if (!over() && !MANUAL()) callTo(k);
    if (over() && S.slots.every((s) => !s)) endSession();
    setTimeout(syncRanks, 50);
  }
  function voidGame(k) {   // no result: players go back to the front without a game counted
    if (isTour()) { tVoid(k); return; }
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

  /* ---------- Tournament mode: single / double elimination or round robin on the open play courts ----------
     Doubles teams are made from the checked-in players (balanced by DinkyKong rating, random, or check-in order).
     Matches are called onto free courts automatically (a round waits until every match before it is finished).
     Results of members still count for their DinkyKong ranking. */
  const isTour = () => S.type === 'tour' && !!S.tour;
  const findEntry = (id) => S.line.find((e) => e.id === id) || S.rest.find((e) => e.id === id);
  const groupOf = (s) => (s && s.eids ? s.eids.map(findEntry).filter(Boolean) : (s ? s.group : []));
  const firstName = (n) => String(n || '').split(' ')[0];
  const FMT = { se: 'Single elimination', de: 'Double elimination', rr: 'Round robin' };
  function tPlan() {   // the teams the bracket would use right now
    const players = S.line.slice();
    if (S.mode === 'singles') return { teams: players.map((e) => [e]), out: [] };
    let order = players.slice();
    if (S.tpair === 'random') { for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; } }
    const out = order.length % 2 ? [order.pop()] : [];
    const teams = [];
    if (S.tpair === 'balanced') {
      order.sort((a, b) => (b.rt || 1000) - (a.rt || 1000));
      for (let i = 0, j = order.length - 1; i < j; i++, j--) teams.push([order[i], order[j]]);
    } else for (let i = 0; i + 1 < order.length; i += 2) teams.push([order[i], order[i + 1]]);
    return { teams, out };
  }
  function tStart() {
    const plan = tPlan();
    if (plan.teams.length < 2) { toast('At least 2 ' + (S.mode === 'singles' ? 'players' : 'teams') + ' for a tournament'); return false; }
    const named = plan.teams.map((g) => ({ name: g.map((e) => firstName(e.name)).join(' & ').slice(0, 18), players: g.map((e) => e.name) }));
    S.tour = PBTour.create({ name: S.name || 'Open play tournament', format: S.tfmt || 'se', draw: S.tpair === 'random' ? 'random' : 'seeded', teams: named, rules: { target: S.to, mode: S.mode } });
    S.tteams = {}; S.tour.teams.forEach((t, i) => { S.tteams[t.id] = plan.teams[i].map((e) => e.id); });
    if (plan.out.length) { S.rest = S.rest.concat(plan.out); toast(plan.out[0].name + ' sits out — odd number of players'); }
    return true;
  }
  function tCall(k) {
    if (!isTour() || S.slots[k]) return false;
    const m = PBTour.nextFor(S.tour); if (!m) return false;
    m.status = 'live'; m.court = k + 1;
    S.slots[k] = { mid: m.id, eids: (S.tteams[m.a] || []).concat(S.tteams[m.b] || []), group: [], at: Date.now(), no: ++S.games, label: m.label };
    return true;
  }
  function tFill() { for (let k = 0; k < S.courts; k++) if (!S.slots[k]) tCall(k); }
  function tFinish(k, winner, sa, sb) {
    const slot = S.slots[k]; if (!slot) return;
    const [A, B] = sides(groupOf(slot));
    const m = { no: slot.no, court: k + 1, label: slot.label, a: names(A), b: names(B), winner, at: Date.now(), dur: Date.now() - slot.at, ma: A.map((e) => e.mid).filter(Boolean), mb: B.map((e) => e.mid).filter(Boolean) };
    if (sa !== '' && sb !== '' && !isNaN(sa) && !isNaN(sb)) m.score = [+sa, +sb];
    S.log.unshift(m); if (m.score) duprRecord(m);
    A.concat(B).forEach((e) => { e.gp = (e.gp || 0) + 1; });
    (winner === 0 ? A : B).forEach((e) => { e.w = (e.w || 0) + 1; }); (winner === 0 ? B : A).forEach((e) => { e.l = (e.l || 0) + 1; });
    PBTour.record(S.tour, slot.mid, [m.score ? { a: m.score[0], b: m.score[1] } : { a: winner === 0 ? 1 : 0, b: winner === 1 ? 1 : 0 }]);
    S.slots[k] = null;
    if (PBTour.champion(S.tour) || PBTour.done(S.tour)) { endSession(); return; }
    tFill();
    setTimeout(syncRanks, 50);
  }
  function tVoid(k) {
    const slot = S.slots[k]; if (!slot) return;
    const m = S.tour.matches.find((x) => x.id === slot.mid); if (m) { m.status = 'ready'; m.court = null; }
    S.slots[k] = null; S.games = Math.max(0, S.games - 1);
  }
  const tName = (id) => PBTour.teamName(S.tour, id);
  function tTeamLine(id) { const g = (S.tteams[id] || []).map(findEntry).filter(Boolean); return g.map((e) => e.name).join(' & '); }
  function tBracketHtml() {
    const t = S.tour, groups = {};
    t.matches.forEach((m) => { if (m.result && m.result.bye) return; const key = m.stage === 'rr' ? 'Round ' + m.round : m.label.replace(/ \d+$/, ''); (groups[key] = groups[key] || []).push(m); });
    return Object.keys(groups).map((g) => '<div class="op-bk"><h3 class="op-sub">' + esc(g) + '</h3>' + groups[g].map((m) => {
      const w = m.result ? m.result.winner : null, sc = m.result && m.result.games && m.result.games[0] && (m.result.pa + m.result.pb > 1) ? m.result.pa + '–' + m.result.pb : '';
      const side = (id, me) => '<span class="' + (w === me ? 'win' : w ? 'lose' : '') + '">' + esc(id == null ? 'TBD' : tName(id)) + '</span>';
      return '<div class="op-bm ' + m.status + '">' + side(m.a, 'a') + '<i>' + (m.status === 'live' ? 'CT ' + m.court : sc || 'vs') + '</i>' + side(m.b, 'b') + '</div>';
    }).join('') + '</div>').join('');
  }
  function tStandHtml() {
    const rows = PBTour.standings(S.tour);
    return '<thead><tr><th>#</th><th>Team</th><th>W</th><th>L</th><th>PD</th></tr></thead><tbody>' + rows.map((r, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(r.name) + '</td><td>' + r.w + '</td><td>' + r.l + '</td><td>' + (r.pd > 0 ? '+' : '') + r.pd + '</td></tr>').join('') + '</tbody>';
  }

  /* ---------- live board: this device publishes the courts; TVs (board.html) and players' phones follow ---------- */
  var pushT = null, waitSince = {};
  const pl = (e) => ({ n: e.name, r: e.rid || null, m: e.mid || null, a: avUrl(e) });
  function nextBlocks() {
    if (isTour()) return [];
    const nd = need(), out = [];
    if (STACK()) { for (let i = 0; i + nd <= S.line.length && out.length < 3; i += nd) out.push(S.line.slice(i, i + nd)); }
    else PBMatch.preview(S.line, mopts(), 3).forEach((g) => out.push(g));
    return out;
  }
  function boardState() {
    const now = Date.now(), line = STACK() ? S.line : PBMatch.priority(S.line);
    line.forEach((e) => { if (!waitSince[e.id]) waitSince[e.id] = now; }); Object.keys(waitSince).forEach((id) => { if (!S.line.some((e) => e.id === id)) delete waitSince[id]; });
    const ev = EV && EV.ev;
    return { v: 1, at: now, phase: S.phase, name: S.name || (ev && ev.title) || 'Open play', club: BRAND && ev ? ev.club : null, logo: BRAND && ev ? ev.logo_url : null, color: BRAND && ev ? ev.color : null,
      mode: MODE(), to: S.to, endsAt: S.endsAt || 0, games: S.games, voice: S.voice !== false,
      courts: Array.from({ length: S.courts }, (_, k) => { const s = S.slots[k]; if (!s) return null; const [A, B] = sides(groupOf(s)); return { no: s.no, at: s.at, label: s.label || null, a: A.map(pl), b: B.map(pl) }; }),
      next: nextBlocks().map((g) => { const [A, B] = sides(g); return { a: A.map(pl), b: B.map(pl) }; }),
      line: S.phase === 'run' && !isTour() ? line.slice(0, 60).map((e) => Object.assign(pl(e), { g: (e.w || 0) + (e.l || 0), s: waitSince[e.id] })) : S.line.slice(0, 60).map(pl),
      rest: S.rest.map(pl), stand: S.phase === 'setup' ? [] : standings().slice(0, 10).map((r) => ({ n: r.name, w: r.w, l: r.l })),
      join: ev ? location.origin + '/play/' + ev.slug : null };
  }
  async function ensureBoard() {
    if (S.board) return S.board;
    if (!window.PBAuth || !PBAuth.client) return null;
    try { const { data } = await PBAuth.client.rpc('dk_op_board_new', { p_event: EV ? EV.ev.id : null }); if (data && data.id) { S.board = data; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} return data; } } catch (e) {}
    return null;
  }
  function pushSoon() { clearTimeout(pushT); if (S.phase === 'setup' && !S.board) return; pushT = setTimeout(pushNow, 600); }
  async function pushNow() {
    const b = await ensureBoard(); if (!b) return;
    try { const { error } = await PBAuth.client.rpc('dk_op_board_push', { p_id: b.id, p_secret: b.secret, p_state: boardState(), p_event: EV ? EV.ev.id : null }); if (error && /NO_BOARD/.test(error.message)) { S.board = null; } } catch (e) {}
  }

  /* ---------- court scoreboards: a DinkyKong scoreboard scores the game; the result comes back here ---------- */
  var resCh = null, resFor = '';
  function listenResults() {
    if (!S.board || resFor === S.board.id || !window.PBAuth || !PBAuth.client) return;
    const sb = PBAuth.client; resFor = S.board.id;
    if (resCh) { try { sb.removeChannel(resCh); } catch (e) {} }
    resCh = sb.channel('opres-' + S.board.id).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'dk_op_results', filter: 'board_id=eq.' + S.board.id }, (p) => takeResult(p.new))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'dk_op_reqs', filter: 'board_id=eq.' + S.board.id }, (p) => takeReq(p.new)).subscribe();
  }
  async function pollResults() {
    if (!S.board || S.phase !== 'run' || !window.PBAuth || !PBAuth.client) return;
    const { data } = await PBAuth.client.from('dk_op_results').select('k,no,winner,sa,sb').eq('board_id', S.board.id).gte('created_at', new Date(Date.now() - 6 * 3600e3).toISOString());
    (data || []).forEach(takeResult);
    const { data: rq } = await PBAuth.client.from('dk_op_reqs').select('id,k,after_no,created_at').eq('board_id', S.board.id).gte('created_at', new Date(Date.now() - 10 * 60e3).toISOString());
    (rq || []).forEach(takeReq);
  }
  // the court's referee (scoreboard remote) asked for the next game on its court
  function takeReq(r) {
    if (!r || S.phase !== 'run' || isTour() || r.k >= S.courts) return;
    S.reqDone = S.reqDone || []; if (S.reqDone.indexOf(r.id) >= 0) return;
    if (Date.now() - new Date(r.created_at || Date.now()).getTime() > 10 * 60e3) return;
    S.reqDone = S.reqDone.concat(r.id).slice(-80);
    if (S.slots[r.k]) { save(); return; }   // already has its next game (auto-call)
    step(() => { if (!callTo(r.k)) toast('Court ' + (r.k + 1) + ' referee asked for the next game — not enough players waiting'); else toast('Court ' + (r.k + 1) + ' referee started the next game'); });
    pushNow();
  }
  function takeResult(r) {
    if (!r || S.phase !== 'run') return;
    const slot = S.slots[r.k]; if (!slot || slot.no !== r.no) return;
    step(() => finish(r.k, r.winner, r.sa == null ? '' : r.sa, r.sb == null ? '' : r.sb));
    toast('Court ' + (r.k + 1) + ' result from the scoreboard: ' + (r.sa != null ? r.sa + '–' + r.sb : (r.winner ? 'B' : 'A') + ' won'));
  }
  setInterval(() => { listenResults(); if (!document.hidden) pollResults(); }, 20000);
  function courtScoreboard(k) {
    const s = S.slots[k]; if (!s) return;
    ensureBoard().then((b) => {
      if (!b) { toast('Needs an internet connection'); return; }
      listenResults();
      const [A, B] = sides(groupOf(s));
      const url = location.origin + '/?opc=' + b.id + '&k=' + k + '&no=' + s.no + '&to=' + S.to + '&a=' + encodeURIComponent(A.map((e) => e.name).join('|')) + '&b=' + encodeURIComponent(B.map((e) => e.name).join('|'));
      let m = $('sbModal');
      if (!m) { m = document.createElement('div'); m.id = 'sbModal'; m.className = 'op-modal'; document.body.appendChild(m); m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-sb=close]')) m.classList.add('hidden'); }); }
      m.classList.remove('hidden');
      m.innerHTML = '<div class="op-card op-tvm"><div class="op-row"><h2 class="op-h">Court ' + (k + 1) + ' scoreboard</h2><button type="button" class="op-x" data-sb="close" aria-label="Close">✕</button></div>'
        + '<div class="op-tvm-b"><div class="op-qr-img" id="sbQr"></div><div><p class="op-note">Scan with the tablet or TV at court ' + (k + 1) + '. It opens the DinkyKong scoreboard with these names; pair the remote as usual.</p><b class="op-tvm-link">' + esc(A.map((e) => e.name).join(' & ')) + ' vs ' + esc(B.map((e) => e.name).join(' & ')) + '</b><p class="op-note sm">When the game ends, the result comes back here by itself. The referee then taps <b>Next Open Play game</b> on the scoreboard remote to load the next players for this court — even when auto-call is off.</p></div></div>'
        + '<div class="op-btns"><a class="op-btn" href="' + esc(url) + '" target="_blank" rel="noopener">Open scoreboard here</a><button type="button" class="op-btn ghost" data-sb="close">Done</button></div></div>';
      PBCommon.loadScript(PBCommon.LIBS.qr).then(() => { const q = qrcode(0, 'M'); q.addData(url); q.make(); $('sbQr').innerHTML = q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }); }).catch(() => {});
    });
  }

  /* ---------- import a list (Reclub participants, a group chat…) ---------- */
  function importList() {
    let m = $('imModal');
    if (!m) { m = document.createElement('div'); m.id = 'imModal'; m.className = 'op-modal'; document.body.appendChild(m); m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-im=close]')) m.classList.add('hidden'); }); }
    m.classList.remove('hidden');
    m.innerHTML = '<div class="op-card op-tvm"><div class="op-row"><h2 class="op-h">Import players</h2><button type="button" class="op-x" data-im="close" aria-label="Close">✕</button></div>'
      + '<p class="op-note">From <b>Reclub</b>: open your event → Participants → select and copy the list. Or copy a list from Messenger / Viber. Paste it below — numbers, bullets, ratings and @handles are cleaned up.</p>'
      + '<textarea id="imText" class="op-im" rows="9" placeholder="1. Ana Cruz (3.5)\n2. Ben Lim\n• Carlo Tan @carlot"></textarea><p class="op-note sm" id="imCount"></p>'
      + '<div class="op-btns"><button type="button" class="op-btn" id="imGo" disabled>Add players</button><button type="button" class="op-btn ghost" data-im="close">Cancel</button></div></div>';
    const parse = () => String($('imText').value || '').split(/\r?\n|,|;/).map((l) => l.replace(/^[\s\d.)#•*·\-–—]+/, '').replace(/@\S+/g, '').replace(/\((?:host|organizer|guest|\d+(?:\.\d+)?)\)/gi, '').replace(/\b\d\.\d{1,3}\b/g, '').replace(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/gu, '').replace(/\s+/g, ' ').trim()).filter((l) => l.length > 1 && !/^(participants?|going|waitlist(ed)?|joined|members?)\b/i.test(l));
    $('imText').oninput = () => { const n = parse().length; $('imCount').textContent = n ? n + ' player' + (n > 1 ? 's' : '') + ' found' : ''; $('imGo').disabled = !n; };
    $('imGo').onclick = () => { const list = parse(); step(() => { const n = addNames(list.join('\n'), S.phase === 'run'); toast(n + ' player' + (n === 1 ? '' : 's') + ' added'); }); m.classList.add('hidden'); };
    setTimeout(() => $('imText').focus(), 50);
  }

  /* ---------- plan limit (free: 2 courts) + online session players ---------- */
  let LIM = 2, PLIM = 16, EV = null, BRAND = false, pairing = null;
  async function loadPlan() {
    if (!PBAuth.user) { LIM = 2; PLIM = 16; planNote(false); render(); return; }
    try { const { data } = await PBAuth.client.rpc('dk_op_plan'); LIM = data ? (data.courts || MAXC) : 2; PLIM = data ? data.players : 16; BRAND = !!(data && data.branding); } catch (e) { LIM = 2; PLIM = 16; }
    if (S.phase === 'setup' && S.courts > LIM) { S.courts = LIM; save(); }
    planNote(false); render(); if (EV) paintClub();
  }
  function planNote(show) {
    let n = $('sPlanNote');
    if (!n) { n = document.createElement('p'); n.id = 'sPlanNote'; n.className = 'op-note op-plan'; $('sCourts').closest('.op-f').after(n); }
    n.innerHTML = LIM >= MAXC ? '' : (LIM === 2 ? 'Free plan: up to 2 courts and 16 players.' : 'Your plan covers ' + LIM + ' courts.') + ' <a href="/play/?tab=plan">' + (PBAuth.user ? 'Start a free trial or get a pass →' : 'Sign in for a 7-day free trial →') + '</a>';
    n.classList.toggle('hidden', !n.innerHTML); if (show) n.classList.add('flash');
  }
  async function regsOf(sb, id) {
    const q = (cols) => sb.from('dk_op_regs').select(cols).eq('event_id', id).eq('status', 'confirmed').order('checked_in_at', { ascending: true, nullsFirst: false });
    const r = await q('id,member_id,name,status,checked_in_at,av,pic');
    const regs = r.data || [], ids = regs.filter((x) => x.member_id).map((x) => x.member_id);
    if (ids.length) { try { const { data: ms } = await sb.from('dk_members').select('id,avatar_url').in('id', ids); (ms || []).forEach((m) => regs.forEach((x) => { if (x.member_id === m.id) x.pic = m.avatar_url; })); } catch (e) {} }
    return { data: regs };
  }
  async function loadEvent() {
    const id = new URLSearchParams(location.search).get('event') || S.eventId; if (!PBAuth.user) { paintClub(); return; } if (!id) { paintClub(); return; }
    const sb = PBAuth.client;
    const [{ data: ev }, { data: regs }] = await Promise.all([sb.from('dk_op_events').select('id,title,courts,slug,organizer,club,logo_url,color').eq('id', id).maybeSingle(), regsOf(sb, id)]);
    if (!ev || ev.organizer !== PBAuth.user.id) { if (S.eventId) { S.eventId = null; save(); } paintClub(); return; }
    EV = { ev, regs: regs || [] };
    if (S.eventId !== ev.id) { S.eventId = ev.id; save(); }
    if (S.phase === 'setup') { if (!S.name) S.name = ev.title.slice(0, 40); if (S.courts !== Math.min(ev.courts, LIM, MAXC)) S.courts = Math.min(ev.courts, LIM, MAXC); save(); render(); }
    paintEvent(); paintClub();
  }
  // "Your club" box on the setup screen: personalize = an online session (logo, club name, colours, contact, registration)
  let myEvents = null;
  async function paintClub() {
    const box = $('opClub'); if (!box) return;
    const ev = EV && EV.ev;
    const brand = document.querySelector('.op-brand');
    if (ev && BRAND && brand) { brand.querySelector('img').src = ev.logo_url || 'icons/dinkykong-logo.png'; brand.querySelector('span').innerHTML = esc(ev.club || 'DINKYKONG') + ' <b>OPEN PLAY</b>'; }
    if (ev) {
      box.innerHTML = '<div class="op-club-on">' + (BRAND && ev.logo_url ? '<img src="' + esc(ev.logo_url) + '" alt="">' : '') + '<div><small>' + esc((BRAND && ev.club) || 'Online session') + '</small><b>' + esc(ev.title) + '</b>'
        + (BRAND ? '' : '<span>Free plan: your logo and club name show with a trial or pass.</span>') + '</div>'
        + '<div class="op-club-a"><a class="op-link" href="/play/?edit=' + ev.id + '">Edit logo & invitation</a><a class="op-link" href="/play/?e=' + ev.id + '">Registrations</a><button type="button" class="op-link" id="clubOff">Unlink</button></div></div>';
      $('clubOff').onclick = () => { if (!confirm('Unlink this online session from the courts screen?')) return; S.eventId = null; EV = null; save(); const u = new URL(location.href); u.searchParams.delete('event'); history.replaceState(null, '', u.pathname + u.search); const b2 = $('evBox'); if (b2) b2.remove(); const br = document.querySelector('.op-brand'); if (br) { br.querySelector('img').src = 'icons/dinkykong-logo.png'; br.querySelector('span').innerHTML = 'DINKYKONG <b>OPEN PLAY</b>'; } paintClub(); };
      return;
    }
    if (!window.PBAuth || !PBAuth.user) {
      box.innerHTML = '<div class="op-club-off"><b>Make it yours</b><span>Add your club logo, name and contact, and let players register and pay online.</span><button type="button" class="op-btn" id="clubSign">Sign in to personalize</button></div>';
      $('clubSign').onclick = () => PBAuth.signIn(location.pathname + location.search); return;
    }
    if (!myEvents) { try { const { data } = await PBAuth.client.from('dk_op_events').select('id,title,starts_at').eq('organizer', PBAuth.user.id).gte('starts_at', new Date(Date.now() - 12 * 3600e3).toISOString()).order('starts_at').limit(20); myEvents = data || []; } catch (e) { myEvents = []; } }
    box.innerHTML = '<div class="op-club-off"><b>Make it yours</b><span>Your club logo, name, colours and contact number go on an <b>online session</b>: its invitation page, the TV court board and the stream overlay. Players can register and pay there too.</span>'
      + '<div class="op-club-a">' + (myEvents.length ? '<select id="clubPick" data-nocaps><option value="">Use one of my sessions…</option>' + myEvents.map((e) => '<option value="' + e.id + '">' + esc(e.title) + ' · ' + new Date(e.starts_at).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' }) + '</option>').join('') + '</select>' : '')
      + '<a class="op-btn" href="/play/?new=1">' + (myEvents.length ? 'New session' : 'Create a session with my club') + '</a></div></div>';
    const pk2 = $('clubPick'); if (pk2) pk2.onchange = () => { if (!pk2.value) return; const u = new URL(location.href); u.searchParams.set('event', pk2.value); history.replaceState(null, '', u.pathname + u.search); loadEvent(); };
  }
  function paintEvent() {
    if (!EV) return;
    let box = $('evBox');
    if (!box) { box = document.createElement('div'); box.id = 'evBox'; box.className = 'op-ev'; $('qrBox').before(box); }
    const ci = EV.regs.filter((r) => r.checked_in_at), all = EV.regs;
    box.innerHTML = '<div><b>' + esc(EV.ev.title) + '</b><span>' + ci.length + ' checked in · ' + all.length + ' confirmed online</span></div>'
      + '<button type="button" class="op-btn" id="evIn"' + (ci.length ? '' : ' disabled') + '>Add checked-in (' + ci.length + ')</button><button type="button" class="op-btn ghost" id="evAll"' + (all.length ? '' : ' disabled') + '>Add all confirmed</button>'
      + '<a class="op-link" href="/play/?e=' + EV.ev.id + '">Registrations ›</a>';
    const add = (list) => step(() => { let n = 0; list.forEach((r) => { if (r.member_id) { if (addMember({ id: r.member_id, name: r.name, avatar: r.pic || null })) n++; } else n += addNames(r.name, S.phase === 'run'); const en = everyone().find((x) => (r.member_id ? x.mid === r.member_id : x.name === clean(r.name))); if (en) { en.rid = r.id; if (!r.member_id && r.av) en.av = r.av; if (!r.member_id && r.pic) en.pic = r.pic; } }); toast(n ? n + ' player' + (n > 1 ? 's' : '') + ' added' : 'Everyone is already on the list'); });
    $('evIn').onclick = () => add(ci); $('evAll').onclick = () => add(all);
  }
  setInterval(() => { if (EV && S.phase !== 'done' && !document.hidden) loadEvent(); }, 30000);

  /* ---------- setup ---------- */
  $('sCourts').innerHTML = Array.from({ length: MAXC }, (_, i) => '<button type="button" data-v="' + (i + 1) + '">' + (i + 1) + '</button>').join('');
  function seg(id, key, num) {
    $(id).addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const v = num ? +b.dataset.v : b.dataset.v;
      if (key === 'courts' && v > LIM && v > S.courts) { planNote(true); toast(LIM === 2 ? 'Free plan: up to 2 courts — start a free trial for more' : 'Your plan covers ' + LIM + ' courts'); return; }
      if (S.phase === 'run' && key === 'courts') { step(() => setCourts(v)); return; }
      if (S.phase === 'run' && ['mode', 'type', 'tfmt', 'tpair'].indexOf(key) >= 0) return;
      if (key === 'mode') renameSoon();
      step(() => { S[key] = v; if (key === 'match') { S.hist = S.hist || { p: {}, o: {} }; if (S.phase === 'run') { reorder(); fillCourts(); } } if (S.phase === 'run' && key === 'minutes') S.endsAt = v ? S.startedAt + v * 60000 : 0; if (S.phase === 'run' && key === 'mix') reorder(); });
    });
  }
  seg('sCourts', 'courts', true); seg('sMatch', 'match'); $('opAuto').addEventListener('click', () => setAuto(MANUAL())); $('opMatch').addEventListener('change', (e) => { const v = e.target.value; step(() => { S.match = v; S.hist = S.hist || { p: {}, o: {} }; if (S.phase === 'run') { reorder(); fillCourts(); } }); toast(e.target.selectedOptions[0].textContent + ' matching'); }); $('sAuto').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setAuto(b.dataset.v === 'on'); }); seg('sType', 'type'); seg('sFmt', 'tfmt'); seg('sPair', 'tpair'); seg('sMode', 'mode'); seg('sMix', 'mix'); seg('sMin', 'minutes', true); seg('sTo', 'to', true);
  function setCourts(n) {
    n = Math.max(1, Math.min(MAXC, n));
    for (let k = n; k < S.slots.length; k++) if (S.slots[k]) { if (isTour()) tVoid(k); else S.line = S.slots[k].group.concat(S.line); }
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
  $('ciImport').onclick = () => importList();
  $('ciClear').onclick = () => { if (S.line.length && confirm('Remove all ' + S.line.length + ' checked-in players?')) step(() => { S.line.forEach(forget); S.line = []; }); };
  $('opStart').onclick = () => step(() => {
    S.line.forEach((e) => { delete e.w; delete e.l; delete e.gp; delete e.mate; delete e.just; });
    if (S.type === 'tour') {
      S.tour = null; if (!tStart()) return;
      S.phase = 'run'; S.startedAt = Date.now(); S.endsAt = 0;
      S.slots = Array.from({ length: S.courts }, () => null); S.games = 0; S.log = [];
      tFill(); return;
    }
    S.tour = null; S.pairs = S.pairs || {};
    S.phase = 'run'; S.startedAt = Date.now(); S.endsAt = S.minutes ? S.startedAt + S.minutes * 60000 : 0;
    S.slots = Array.from({ length: S.courts }, () => null); S.games = 0; S.log = [];
    reorder(); fillCourts();
  });

  /* ---------- running ---------- */
  $('lateForm').onsubmit = (e) => { e.preventDefault(); const v = $('lateName').value; if (!v.trim()) return; step(() => addNames(v, true)); $('lateName').value = ''; };
  function tagAct(b) {
    const e = everyone().find((x) => x.id === b.dataset.id); if (!e) return false;
    if (b.dataset.act === 'lv') { step(() => { e.lv = ((e.lv || 0) + 1) % 5; }); return true; }
    if (b.dataset.act === 'gd') { step(() => { e.gd = e.gd === 'M' ? 'F' : e.gd === 'F' ? undefined : 'M'; }); return true; }
    if (b.dataset.act === 'pair') {
      S.pairs = S.pairs || {};
      const cur = S.pairs[e.id];
      if (cur) { step(() => { delete S.pairs[cur]; delete S.pairs[e.id]; }); toast('Unpaired'); return true; }
      if (!pairing || pairing === e.id) { pairing = pairing === e.id ? null : e.id; render(); if (pairing) toast('Now tap 🔗 on ' + e.name.split(' ')[0] + '’s partner'); return true; }
      const a = pairing; pairing = null;
      step(() => { [a, e.id].forEach((x) => { const o = S.pairs[x]; if (o) delete S.pairs[o]; }); S.pairs[a] = e.id; S.pairs[e.id] = a; });
      const ma = everyone().find((x) => x.id === a); toast((ma ? ma.name : '') + ' & ' + e.name + ' will play together');
      return true;
    }
    return false;
  }
  $('opLine').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    if (tagAct(b)) return;
    const id = b.dataset.id, i = S.line.findIndex((x) => x.id === id); if (i < 0) return;
    if (b.dataset.act === 'rest') step(() => { S.rest.push(S.line.splice(i, 1)[0]); reorder(); });
    if (b.dataset.act === 'del' && confirm('Remove ' + S.line[i].name + ' from the session?')) step(() => { forget(S.line[i]); S.line.splice(i, 1); reorder(); });
  });
  $('ciList').addEventListener('click', (e) => {
    const t = e.target.closest('button[data-act="lv"],button[data-act="gd"]'); if (t) { tagAct(t); return; }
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
    if (b.dataset.act === 'pick' || b.dataset.act === 'edit') openPicker(k);
    if (b.dataset.act === 'say') { const s2 = S.slots[k]; if (s2) announce(k, groupOf(s2), true); }
    if (b.dataset.act === 'sbd') courtScoreboard(k);
  });
  $('opShuffle').onclick = () => step(() => { S.seed = (S.seed || 1) + 13; });
  $('opVoice').onclick = () => step(() => { S.voice = S.voice === false; if (S.voice) speak('Voice calls on.'); });

  /* ---------- voice: call each game out loud (English) ---------- */
  const sayName = (n) => String(n || '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  function speak(t) {
    try {
      if (!('speechSynthesis' in window)) return;
      const u = new SpeechSynthesisUtterance(t); u.lang = 'en-US'; u.rate = 0.95;
      const vs = speechSynthesis.getVoices(), v = vs.find((x) => /^en[-_](US|GB|PH|AU)/i.test(x.lang) && /female|samantha|zira|google/i.test(x.name)) || vs.find((x) => /^en/i.test(x.lang)); if (v) u.voice = v;
      speechSynthesis.speak(u);
    } catch (e) {}
  }
  function announce(k, group, force) {
    if ((S.voice === false && !force) || !group || !group.length) return;
    const [A, B] = sides(group), nm = (side) => side.map((e) => sayName(e.name)).join(' and ');
    speak('Court ' + (k + 1) + '. ' + nm(A) + ', versus, ' + nm(B) + '. Please proceed to court ' + (k + 1) + '.');
  }

  /* ---------- manual matching: choose the players for a court ---------- */
  let pk = null;   // { k, sel: [ids], editing, orig }
  function openPicker(k) {
    const cur = S.slots[k];
    pk = { k, sel: cur ? groupOf(cur).map((e) => e.id) : [], editing: !!cur, orig: cur ? groupOf(cur).map((e) => e.id) : [] };
    let m = $('pkModal');
    if (!m) { m = document.createElement('div'); m.id = 'pkModal'; m.className = 'op-modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); document.body.appendChild(m); m.addEventListener('click', pickClick); }
    m.classList.remove('hidden'); paintPicker();
  }
  const pool = () => (pk.editing ? groupOf(S.slots[pk.k]) : []).concat(PBMatch.priority(S.line));
  function paintPicker() {
    const m = $('pkModal'), n = need(), half = n / 2, all = pool(), byId = (id) => all.find((e) => e.id === id);
    const slot = (i) => { const e = byId(pk.sel[i]); return '<button type="button" class="op-pk-s' + (e ? ' on' : '') + '" data-pk="slot" data-i="' + i + '">' + (e ? face(e) + '<b>' + esc(e.name) + '</b><small>tap to remove</small>' : '<small>' + (i < half ? 'Side A' : 'Side B') + '</small>') + '</button>'; };
    const full = pk.sel.filter(Boolean).length === n;
    m.innerHTML = '<div class="op-card op-pk"><div class="op-row"><h2 class="op-h">Court ' + (pk.k + 1) + (pk.editing ? ' · change players' : ' · pick players') + '</h2><button type="button" class="op-x" data-pk="close" aria-label="Close">✕</button></div>'
      + '<div class="op-pk-m"><div>' + Array.from({ length: half }, (_, i) => slot(i)).join('') + '</div><em>VS</em><div>' + Array.from({ length: half }, (_, i) => slot(i + half)).join('') + '</div></div>'
      + '<div class="op-pk-tools"><button type="button" class="op-btn ghost" data-pk="suggest">✨ Suggest</button><button type="button" class="op-btn ghost" data-pk="swap"' + (n === 4 && full ? '' : ' disabled') + '>⇄ Switch partners</button><button type="button" class="op-btn ghost" data-pk="clear">Clear</button></div>'
      + '<p class="op-note sm">Fewest games and longest wait first. Tap a player to put them on court.</p>'
      + '<div class="op-pk-list">' + all.map((e) => { const i = pk.sel.indexOf(e.id); return '<button type="button" class="op-pk-p' + (i >= 0 ? ' on' : '') + '" data-pk="p" data-id="' + e.id + '">' + face(e) + '<span class="op-pk-t"><b>' + esc(e.name) + '</b><small>' + ((e.w || 0) + (e.l || 0)) + ' games' + (e.lv ? ' · ' + LVT[e.lv] : e.rt ? ' · ' + e.rt : '') + (e.gd ? ' · ' + (e.gd === 'M' ? '♂' : '♀') : '') + (pk.orig.includes(e.id) ? ' · on court' : '') + '</small></span>' + (i >= 0 ? '<i>' + (i < half ? 'A' : 'B') + '</i>' : '') + '</button>'; }).join('') + '</div>'
      + '<div class="op-btns"><button type="button" class="op-btn big" data-pk="go"' + (full ? '' : ' disabled') + '>' + (pk.editing ? 'Save players' : 'Start game on court ' + (pk.k + 1)) + '</button><button type="button" class="op-btn ghost" data-pk="close">Cancel</button></div></div>';
  }
  function pickClick(e) {
    const m = $('pkModal'); if (e.target === m) { m.classList.add('hidden'); return; }
    const b = e.target.closest('[data-pk]'); if (!b) return;
    const n = need(), a = b.dataset.pk;
    if (a === 'close') { m.classList.add('hidden'); return; }
    if (a === 'p') { const id = b.dataset.id, i = pk.sel.indexOf(id); if (i >= 0) pk.sel[i] = null; else { let j = pk.sel.findIndex((x) => !x); if (j < 0) j = pk.sel.length; if (j >= n) { toast('Court is full — tap a player to remove'); return; } pk.sel[j] = id; } }
    if (a === 'slot') pk.sel[+b.dataset.i] = null;
    if (a === 'clear') pk.sel = [];
    if (a === 'swap' && n === 4) { const t = pk.sel[1]; pk.sel[1] = pk.sel[2]; pk.sel[2] = t; }
    if (a === 'suggest') { const p = PBMatch.pick(pool(), Object.assign(mopts(), { mode: KOTC() || STACK() ? 'fair' : MODE(), seed: Date.now() % 9973 })); if (p) pk.sel = p.ids.slice(); else toast('Not enough players waiting'); }
    if (a === 'go') {
      const ids = pk.sel.filter(Boolean); if (ids.length !== n) return;
      const k = pk.k;
      step(() => {
        const cur = S.slots[k];
        if (cur) {   // change players on a running game: anyone taken off goes back to the front of the line
          const old = groupOf(cur), off = old.filter((x) => !ids.includes(x.id));
          const incoming = takeGroup(ids.filter((id) => !old.some((x) => x.id === id)));
          const all2 = old.concat(incoming);
          cur.group = ids.map((id) => all2.find((x) => x.id === id)); delete cur.eids;
          S.line = off.concat(S.line);
          announce(k, cur.group);
        } else startOn(k, takeGroup(ids));
        reorder();
      });
      m.classList.add('hidden'); return;
    }
    pk.sel = pk.sel.slice(0, n); paintPicker();
  }


  /* ---------- result dialog ---------- */
  let resK = -1;
  function openResult(k, w) {
    const slot = S.slots[k]; if (!slot) return; resK = k;
    const [A, B] = sides(groupOf(slot));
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
    if (document.body.classList.contains('tv')) return tvHere();
    let m = $('tvModal');
    if (!m) { m = document.createElement('div'); m.id = 'tvModal'; m.className = 'op-modal'; document.body.appendChild(m); m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-tv=close]')) m.classList.add('hidden'); if (e.target.closest('[data-tv=here]')) { m.classList.add('hidden'); tvHere(); } }); }
    m.classList.remove('hidden');
    m.innerHTML = '<div class="op-card op-tvm"><div class="op-row"><h2 class="op-h">TV court board</h2><button type="button" class="op-x" data-tv="close" aria-label="Close">✕</button></div><div class="op-tvm-b"><div class="op-qr-img" id="tvQr"></div><div><p class="op-note">Open this on the TV, a laptop or a tablet at the courts. It updates live and calls each game out loud.</p><b class="op-tvm-link" id="tvLink">Connecting…</b><p class="op-note sm">Players who registered online also see “You’re up on Court 2” on their phones.</p><p class="op-note sm op-obs" id="tvObs"></p></div></div>'
      + '<div class="op-btns"><a class="op-btn" id="tvOpen" target="_blank" rel="noopener">Open TV board</a><button type="button" class="op-btn ghost" data-tv="here">Show on this screen</button></div></div>';
    ensureBoard().then((b) => {
      if (!b) { $('tvLink').textContent = 'Needs an internet connection'; return; }
      const url = location.origin + '/board.html?c=' + b.id;
      $('tvLink').textContent = url.replace(/^https?:\/\//, ''); $('tvOpen').href = url; pushNow();
      $('tvObs').innerHTML = 'OBS overlay (Browser Source, 1920×1080): <code>' + url + '&amp;obs=1</code> <button type="button" class="op-link" id="tvObsCopy">Copy</button>';
      $('tvObsCopy').onclick = () => { const t = url + '&obs=1'; (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('OBS link copied'), () => prompt('OBS Browser Source URL:', t)); };
      PBCommon.loadScript(PBCommon.LIBS.qr).then(() => { const q = qrcode(0, 'M'); q.addData(url); q.make(); $('tvQr').innerHTML = q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }); }).catch(() => {});
    });
  };
  function tvHere() {
    const on = !document.body.classList.contains('tv'); document.body.classList.toggle('tv', on);
    $('opTv').textContent = on ? 'Exit TV board' : 'TV board';
    if (on && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    render();
  };
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('tv')) tvHere(); });
  $('doneNew').onclick = () => {
    const players = standings().map((p) => p.name);
    const keep = confirm('Start a new session with the same ' + players.length + ' players checked in?');
    step(() => { S = fresh({ name: S.name, courts: S.courts, mode: S.mode, mix: S.mix, minutes: S.minutes, to: S.to, type: S.type, tfmt: S.tfmt, tpair: S.tpair, match: S.match || 'fair', auto: S.auto !== false, board: S.board, eventId: S.eventId }); if (keep) { addNames(players.join('\n')); } });
    qrFor = ''; ensureOnline();
  };
  function csvGames() {
    const rows = [['Game', 'Court', 'Team A', 'Team B', 'Winner', 'Score A', 'Score B', 'Minutes']].concat((S.log || []).slice().reverse().map((m) => [m.no, m.court, m.a.join(' & '), m.b.join(' & '), m.winner === 0 ? 'A' : 'B', m.score ? m.score[0] : '', m.score ? m.score[1] : '', Math.round((m.dur || 0) / 60000)]));
    const st = [[], ['Rank', 'Player', 'W', 'L', 'Games']].concat(standings().map((p, i) => [i + 1, p.name, p.w, p.l, p.gp]));
    return rows.concat(st).map((r) => r.map((c) => { c = String(c == null ? '' : c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(',')).join('\r\n');
  }
  function addDoneTools() {
    if ($('doneCsv')) return;
    const box = $('doneCopy').parentNode;
    box.insertAdjacentHTML('beforeend', '<button class="op-btn ghost" type="button" id="doneCsv">Download CSV</button><button class="op-btn ghost" type="button" id="donePost">Post recap to Community</button>');
    $('doneCsv').onclick = () => { const b = new Blob(['\ufeff' + csvGames()], { type: 'text/csv' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = (S.name || 'open-play').replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '-results.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
    $('donePost').onclick = async () => {
      if (!window.PBAuth || !PBAuth.user) { if (confirm('Sign in to post the recap to the DinkyKong Community?')) PBAuth.signIn(location.href); return; }
      const sb = PBAuth.client, { data: mem } = await sb.from('dk_members').select('id').eq('id', PBAuth.user.id).maybeSingle();
      if (!mem) { toast('Create your DinkyKong profile first'); return; }
      const rows = standings(), players = rows.length, mins = S.endedAt && S.startedAt ? Math.round((S.endedAt - S.startedAt) / 60000) : 0;
      const ch = S.tour ? PBTour.champion(S.tour) : null;
      let body = '🏓 ' + (S.name || 'Open play') + ' recap\n' + players + ' players · ' + (S.log || []).length + ' games · ' + S.courts + ' court' + (S.courts > 1 ? 's' : '') + (mins ? ' · ' + Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm' : '') + '\n';
      if (ch) body += '🏆 Champion: ' + tName(ch) + '\n';
      body += '\nTop players\n' + rows.slice(0, 5).map((p, i) => ['🥇', '🥈', '🥉', '4.', '5.'][i] + ' ' + p.name + ' ' + p.w + '–' + p.l).join('\n') + '\n\nThanks for playing! Run your own open play on dinkykong.pro/play';
      const cap = prompt('Edit the recap before posting:', body); if (cap === null) return;
      $('donePost').disabled = true;
      const { error } = await sb.from('dk_posts').insert({ author: PBAuth.user.id, kind: 'post', body: cap.trim().slice(0, 1000) });
      $('donePost').disabled = false;
      if (error) { toast(/RATE_LIMIT/.test(error.message) ? 'Too many posts — try later' : 'Could not post'); return; }
      toast('Recap posted to the Community ✓');
    };
  }
  $('doneCopy').onclick = () => {
    const rows = standings();
    const ch = S.tour ? PBTour.champion(S.tour) : null;
    const t = (S.name || 'DinkyKong Open Play') + (ch ? ' — champion: ' + tName(ch) + ' (' + tTeamLine(ch) + ')' : '') + ' — final standings\n' + rows.map((p, i) => (i + 1) + '. ' + p.name + '  ' + p.w + 'W-' + p.l + 'L').join('\n') + '\n\n' + S.log.length + ' games · dinkykong.pro';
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
      if (S.phase !== 'done') { (st.players || []).forEach((p) => { if (addMember(p)) changed = true; }); (st.guests || []).forEach((g) => { if (addGuest(g)) changed = true; }); if (st.guests) { const ids = new Set(st.guests.map((g) => g.id)); const n0 = S.line.length; S.line = S.line.filter((e) => !e.gid || ids.has(e.gid)); if (S.line.length !== n0) changed = true; } }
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
          const r = await PBRank.record(on.id, on.secret, S.sid + '-g' + m.no, S.mode === 'singles' ? 'S' : 'D', m.ma, m.mb, m.winner, m.score ? m.score[0] : null, m.score ? m.score[1] : null, m.score ? [[m.score[0], m.score[1]]] : null, S.scoring === 'rally' ? 'RALLY' : 'SIDEOUT');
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
  const LVN = ['–', 'B', 'I', 'A', 'P'], LVT = ['Set level', 'Beginner', 'Intermediate', 'Advanced', 'Pro'];
  const tags = (e) => '<button type="button" class="op-tg lv' + (e.lv || 0) + '" data-act="lv" data-id="' + e.id + '" title="' + LVT[e.lv || 0] + (e.rt ? ' · members use their rating' : '') + '">' + LVN[e.lv || 0] + '</button>'
    + (MODE() === 'mixed' ? '<button type="button" class="op-tg gd" data-act="gd" data-id="' + e.id + '" title="Man / woman">' + (e.gd === 'M' ? '♂' : e.gd === 'F' ? '♀' : '?') + '</button>' : '')
    + (need() === 4 && !STACK() ? pairTag(e) : '');
  function pairTag(e) {
    const m = S.pairs && S.pairs[e.id], mate = m && everyone().find((x) => x.id === m);
    return '<button type="button" class="op-tg pr' + (mate ? ' on' : pairing === e.id ? ' wait' : '') + '" data-act="pair" data-id="' + e.id + '" title="' + (mate ? 'Plays with ' + esc(mate.name) + ' — tap to unpair' : 'Play together: tap here, then tap the partner') + '">🔗' + (mate ? '<span>' + esc(firstName(mate.name)) + '</span>' : '') + '</button>';
  }
  const rec = (e) => tag(e) + (e.gp ? '<small>' + (e.w || 0) + '–' + (e.l || 0) + '</small>' : '<small class="new">NEW</small>');
  function segOn(id, v) { document.querySelectorAll('#' + id + ' button').forEach((b) => b.classList.toggle('on', String(b.dataset.v) === String(v))); }

  const NOTE = {
    fair: 'Fair rotation: whoever has played the fewest games and waited longest goes on next, with new partners and opponents every game.',
    balanced: 'Balanced: fair rotation, and the two sides are made as even as possible using DinkyKong ratings or the level you tag (B / I / A).',
    skill: 'Skill groups: players of a similar level play together. Tag guests B, I or A; members use their DinkyKong rating.',
    mixed: 'Mixed doubles: each side is one man and one woman. Tag each player ♂ or ♀.',
    kotc: 'Winners stay: winners keep the court (up to 3 wins in a row), the next players in line challenge them.',
    stack: 'Paddle stack: winners play winners, losers play losers. Everyone plays once before anyone plays twice, and new arrivals go first.',
  };
  function render() {
    $('op').dataset.phase = S.phase;
    segOn('sCourts', S.courts); document.querySelectorAll('#sCourts button').forEach((b) => { const lk = +b.dataset.v > LIM; b.classList.toggle('lock', lk); b.title = lk ? 'Needs a trial or pass' : ''; }); segOn('sMode', S.mode); segOn('sMix', S.mix); segOn('sMin', S.minutes); segOn('sTo', S.to);
    const T = S.type === 'tour';
    segOn('sType', S.type || 'queue'); segOn('sFmt', S.tfmt || 'se'); segOn('sPair', S.tpair || 'balanced');
    segOn('sMatch', MODE()); $('sMatchRow').classList.toggle('hidden', T); segOn('sAuto', S.auto === false ? 'off' : 'on'); $('sAutoRow').classList.toggle('hidden', T);
    $('sMixRow').classList.toggle('hidden', S.mode === 'singles' || T || !STACK());
    $('sMinRow').classList.toggle('hidden', T); $('sFmtRow').classList.toggle('hidden', !T); $('sPairRow').classList.toggle('hidden', !T || S.mode === 'singles');
    $('sNote').textContent = T ? ({ se: 'Lose once and you are out. Byes are given automatically when the number of teams is not 4, 8, 16…', de: 'Teams are out after two losses: a winners and a losers bracket, then the grand final (with a reset if the losers-bracket team wins).', rr: 'Every team plays every other team once. Standings by wins, then point difference.' })[S.tfmt || 'se'] + ' Free courts get the next match automatically.'
      : NOTE[MODE()] + (S.auto === false ? ' Auto-call is off: tap a free court to call the suggested game or pick players yourself.' : ' Free courts are filled automatically — you can still pick players for any court.');
    $('opStart').textContent = T ? 'Start tournament' : 'Start open play';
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
    $('ciList').innerHTML = S.line.map((e, i) => '<li><span class="op-n">' + (i + 1) + '</span>' + face(e) + '<div class="op-who"><b>' + esc(e.name) + '</b><span class="op-meta">' + tag(e, true) + '</span></div><div class="op-tools">' + tags(e) + '<button type="button" class="op-x" data-act="del" data-id="' + e.id + '" aria-label="Remove ' + esc(e.name) + '">✕</button></div></li>').join('') || '<li class="op-empty">Add the players who are here. You can paste a whole list.</li>';
    $('opStart').disabled = n < nd;
    if (S.type === 'tour') { const pl = tPlan(), nt = pl.teams.length; $('opStart').disabled = nt < 2; $('ciNeed').textContent = nt < 2 ? 'At least ' + (S.mode === 'singles' ? 2 : 4) + ' players for a tournament.' : nt + ' ' + (S.mode === 'singles' ? 'players' : 'teams') + ' · ' + FMT[S.tfmt || 'se'] + (pl.out.length ? ' · 1 player sits out (odd number)' : ''); return; }
    const courtsUsed = Math.min(S.courts, Math.floor(n / nd));
    $('ciNeed').textContent = n < nd ? 'At least ' + nd + ' players to start.' : courtsUsed + ' of ' + S.courts + ' court' + (S.courts > 1 ? 's' : '') + ' will be filled · ' + Math.max(0, n - courtsUsed * nd) + ' waiting';
  }
  const IC = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    hand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-6-2.4l-3.6-3.6a2 2 0 0 1 2.8-2.8L7 15"/></svg>',
    flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 22V4a1 1 0 0 1 1-1h11l-2 4 2 4H5"/></svg>',
    swap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m16 3 4 4-4 4M20 7H4M8 21l-4-4 4-4M4 17h16"/></svg>',
    say: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>',
    tv: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>'
  };
  const cHead = (k, sub, tm) => '<header><span class="op-cn">' + (k + 1) + '</span><div class="op-ct"><b>Court ' + (k + 1) + '</b><small>' + sub + '</small></div>' + (tm || '') + '</header>';
  function courtHtml(k) {
    const s = S.slots[k];
    if (!s && isTour()) {
      const nx = PBTour.nextFor(S.tour);
      return '<article class="op-court free">' + cHead(k, 'Open') + '<div class="op-free">' + (nx ? '<button type="button" class="op-btn" data-act="call" data-k="' + k + '">' + IC.play + 'Call ' + esc(nx.label.toLowerCase()) + '</button>' : '<p>' + (S.tour.matches.some((m) => m.status === 'live') ? 'Waiting for the round to finish' : 'No more matches') + '</p>') + '</div></article>';
    }
    if (!s) {
      const can = !over() && S.line.length >= need();
      return '<article class="op-court free">' + cHead(k, over() ? 'Session time is up' : MANUAL() ? 'Open · waiting for you' : 'Open')
        + '<div class="op-free">' + (can ? '<div class="op-free-b"><button type="button" class="op-btn" data-act="call" data-k="' + k + '">' + IC.play + (MANUAL() ? 'Call suggested game' : 'Call next game') + '</button><button type="button" class="op-btn ghost" data-act="pick" data-k="' + k + '">' + IC.hand + 'Pick players</button></div>' : '<p>' + (over() ? 'No new games after the time limit.' : 'Waiting for ' + need() + ' players') + '</p>') + '</div></article>';
    }
    const [A, B] = sides(groupOf(s));
    const team = (side, w) => '<button type="button" class="op-team t' + w + '" data-act="result" data-k="' + k + '" data-w="' + w + '">' + side.map((e) => '<span class="op-pl">' + face(e, 'ct') + '<span class="op-pn"><b>' + esc(e.name) + '</b><small' + (e.gp ? '>' + (e.w || 0) + 'W · ' + (e.l || 0) + 'L' : ' class="new">NEW') + (e.mid ? ' <em class="op-mb" title="Ranked member">★ ranked</em>' : '') + '</small></span></span>').join('') + '<i>Tap · ' + (w ? 'B' : 'A') + ' won</i></button>';
    return '<article class="op-court live' + (s.op ? ' ref' : '') + '">' + cHead(k, (s.label ? esc(s.label) : 'Game ' + s.no) + ' · to ' + S.to, '<time class="op-tm" data-since="' + s.at + '">' + mmss(Date.now() - s.at) + '</time>')
      + '<div class="op-match">' + team(A, 0) + '<em>VS</em>' + team(B, 1) + '</div>'
      + '<footer class="op-court-f"><button type="button" class="op-cb pri" data-act="result" data-k="' + k + '">' + IC.flag + 'Result</button>' + (isTour() ? '' : '<button type="button" class="op-cb" data-act="edit" data-k="' + k + '">' + IC.swap + 'Change</button>') + '<button type="button" class="op-cb" data-act="say" data-k="' + k + '" title="Call this game out loud">' + IC.say + 'Call</button>' + (isTour() ? '' : '<button type="button" class="op-cb" data-act="sbd" data-k="' + k + '" title="Referee: score on a DinkyKong scoreboard — the result comes back here and the referee can start the next game">' + IC.tv + 'Referee</button>') + '</footer></article>';
  }
  function renderRun() {
    $('opCourts').dataset.n = S.courts;
    $('opCourts').innerHTML = S.slots.map((_, k) => courtHtml(k)).join('');
    const T = isTour();
    $('hNext').textContent = T ? 'Next matches' : 'Up next'; $('hWait').textContent = T ? (S.mode === 'singles' ? 'Players' : 'Teams') : 'Waiting';
    $('hStand').textContent = T ? (S.tour.format === 'rr' ? 'Standings' : 'Bracket') : 'Standings';
    $('qrBox2').classList.toggle('hidden', T); $('lateForm').classList.toggle('hidden', T);
    $('opBracket').classList.toggle('hidden', !T || S.tour.format === 'rr'); $('opStand').classList.toggle('hidden', T && S.tour.format !== 'rr');
    if (T) {
      const pr = PBTour.progress(S.tour);
      const nxt = S.tour.matches.filter((m) => m.status === 'ready').slice(0, 4);
      $('opNext').innerHTML = nxt.map((m, i) => '<div class="op-nx"><span>' + (i + 1) + '</span><b>' + esc(tName(m.a)) + '</b><em>vs</em><b>' + esc(tName(m.b)) + '</b><small class="op-nl">' + esc(m.label) + '</small></div>').join('') || '<p class="op-empty">' + pr.done + ' of ' + pr.total + ' matches played. The next round is called when this one finishes.</p>';
      $('lnCount').textContent = S.tour.teams.length + ' · ' + FMT[S.tour.format];
      const st = S.tour.format === 'rr' ? PBTour.standings(S.tour) : null;
      $('opLine').innerHTML = S.tour.teams.map((t, i) => { const r = st && st.find((x) => x.id === t.id); return '<li><span class="op-n">' + (i + 1) + '</span><b>' + esc(t.name) + (tTeamLine(t.id) !== t.name ? '<small class="op-tl">' + esc(tTeamLine(t.id)) + '</small>' : '') + '</b>' + (r ? '<small>' + r.w + '–' + r.l + '</small>' : '') + '</li>'; }).join('');
      $('opRestWrap').classList.toggle('hidden', !S.rest.length);
      $('opRest').innerHTML = S.rest.map((e) => '<li><b>' + esc(e.name) + '</b>' + tag(e) + '</li>').join('');
      if (S.tour.format === 'rr') $('opStand').innerHTML = tStandHtml(); else $('opBracket').innerHTML = tBracketHtml();
      return;
    }
    // up next: the next blocks of the projected line
    const nd = need(), blocks = [];
    if (STACK()) { for (let i = 0; i + nd <= S.line.length && blocks.length < 3; i += nd) blocks.push(S.line.slice(i, i + nd)); }
    else PBMatch.preview(S.line, mopts(), 3).forEach((g) => blocks.push(g));
    $('hNext').textContent = MANUAL() ? 'Suggested games' : 'Up next'; $('opShuffle').classList.toggle('hidden', STACK());
    $('opVoice').textContent = S.voice === false ? '🔇 Voice off' : '🔊 Voice on';
    paintBar();
    $('opNext').innerHTML = blocks.map((g, i) => { const [A, B] = sides(g); const fs = (X) => '<i class="op-fs">' + X.map((e) => face(e)).join('') + '</i>'; return '<div class="op-nx"><span>' + (i + 1) + '</span>' + fs(A) + '<b>' + esc(sideName(A)) + '</b><em>vs</em><b>' + esc(sideName(B)) + '</b>' + fs(B) + '</div>'; }).join('')
      || '<p class="op-empty">' + (over() ? 'Session time is up — finishing the last games.' : 'Everyone is on court. The next game is called when a court finishes.') + '</p>';
    $('lnCount').textContent = S.line.length ? S.line.length + ' waiting' : '';
    const shown = STACK() ? S.line : PBMatch.priority(S.line);
    $('opLine').innerHTML = shown.map((e, i) => '<li><span class="op-n">' + (i + 1) + '</span>' + face(e) + '<div class="op-who"><b>' + esc(e.name) + '</b><span class="op-meta">' + rec(e) + '</span></div><div class="op-tools">' + tags(e)
      + '<button type="button" class="op-x txt" data-act="rest" data-id="' + e.id + '" title="Sit out (water break, injury…)">Rest</button>'
      + '<button type="button" class="op-x" data-act="del" data-id="' + e.id + '" aria-label="Remove ' + esc(e.name) + '">✕</button></div></li>').join('') || '<li class="op-empty">Nobody waiting.</li>';
    $('opRestWrap').classList.toggle('hidden', !S.rest.length);
    $('opRest').innerHTML = S.rest.map((e) => '<li>' + face(e) + '<div class="op-who"><b>' + esc(e.name) + '</b><span class="op-meta">' + rec(e) + '</span></div><div class="op-tools"><button type="button" class="op-x txt" data-act="back" data-id="' + e.id + '">Back in</button><button type="button" class="op-x" data-act="del" data-id="' + e.id + '" aria-label="Remove ' + esc(e.name) + '">✕</button></div></li>').join('');
    $('opStand').innerHTML = standTable(standings().slice(0, 12));
  }
  function paintBar() {
    const on = S.slots.filter(Boolean).length, play = S.slots.reduce((n, x) => n + (x ? groupOf(x).length : 0), 0);
    const k = (v, l, c) => '<div class="op-k' + (c ? ' ' + c : '') + '"><b>' + v + '</b><span>' + l + '</span></div>';
    $('opKpi').innerHTML = k(total(), 'Players') + k(play, 'On court', 'g') + k(S.line.length, 'Waiting', 'y') + k(on + '/' + S.courts, 'Courts live') + k(S.log.length, 'Games played');
    $('opAuto').classList.toggle('on', !MANUAL()); $('opAuto').setAttribute('aria-checked', String(!MANUAL()));
    const sel = $('opMatch'); if (sel && document.activeElement !== sel) sel.value = MODE();
  }
  function standTable(rows) {
    return '<thead><tr><th>#</th><th>Player</th><th>W</th><th>L</th><th>GP</th></tr></thead><tbody>'
      + rows.map((p, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(p.name) + '</td><td>' + p.w + '</td><td>' + p.l + '</td><td>' + p.gp + '</td></tr>').join('')
      + '</tbody>';
  }
  function renderDone() {
    addDoneTools();
    const rows = standings();
    const T = !!S.tour, ch = T ? PBTour.champion(S.tour) : null;
    $('doneChamp').classList.toggle('hidden', !ch);
    if (ch) $('doneChamp').innerHTML = '<small>🏆 CHAMPION · ' + esc(FMT[S.tour.format]) + '</small><b>' + esc(tName(ch)) + '</b>' + (tTeamLine(ch) !== tName(ch) ? '<span>' + esc(tTeamLine(ch)) + '</span>' : '');
    $('doneTitle').textContent = (S.name || 'Open play') + ' · final standings';
    $('doneSub').textContent = S.log.length + ' game' + (S.log.length === 1 ? '' : 's') + ' on ' + S.courts + ' court' + (S.courts > 1 ? 's' : '') + ' · ' + mmss((S.endedAt || Date.now()) - S.startedAt)
      + (S.log.some((m) => m.score) ? ' · scored games are in DUPR results' : '');
    $('doneStand').innerHTML = T && S.tour.format === 'rr' ? tStandHtml() : standTable(rows);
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
  if (window.PBAuth && PBAuth.enabled) PBAuth.init().then(() => { const mine = () => { if (S.on && !S.on.host && PBAuth.user) PBRank.claim(S.on.code).then(poll).catch(() => {}); }; mine(); PBAuth.onChange(() => { mine(); poll(); loadPlan(); myEvents = null; loadEvent(); }); loadPlan(); loadEvent(); }).catch(() => {});
  PBCommon.keepAwake && PBCommon.keepAwake();
  setInterval(() => { if (S.phase === 'run' && !document.hidden) pushSoon(); }, 60000);
  PBCommon.registerSW && PBCommon.registerSW();
})();
