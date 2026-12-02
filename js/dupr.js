/* DUPR results: every finished match on this computer (TV scoreboard, open play, LIVE courts and tournaments)
 * is kept in a local log. Players get their DUPR ID once (saved by name), and the log exports as DUPR's
 * club "Import Matches via CSV" file. (Direct sending through the DUPR Partner API comes after DUPR approval.) */
(function () {
  const LOG = 'aopb.dupr.log', IDS = 'aopb.dupr.ids', CFG = 'aopb.dupr.cfg', MAX = 600;
  const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const key = (n) => String(n || '').replace(/\s+/g, ' ').trim().toUpperCase();
  const cleanId = (s) => String(s || '').replace(/[^0-9a-z]/gi, '').toUpperCase().slice(0, 12);
  const validId = (s) => /^[0-9A-Z]{4,12}$/.test(cleanId(s));
  const ymd = (t) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

  // the players of a finished match, by team (singles: one per team)
  function playersOf(st) {
    const s = st.settings, single = s.mode === 'singles';
    return [0, 1].map((t) => {
      const p = (s.players && s.players[t]) || [];
      const list = (single ? [p[0]] : [p[0], p[1]]).map((x) => String(x || '').trim());
      return list;
    });
  }

  /* Save (or update) a finished match. meta: { source: 'board'|'open'|'live'|'tour', event, court } */
  let lastSig = '';
  function record(st, meta) {
    if (!st || !st.matchOver || !st.id || !st.gameLog || !st.gameLog.length) return;
    const games = st.gameLog.slice(0, 5).map((g) => [g.a, g.b]);
    const sig = st.id + '|' + JSON.stringify(games);
    if (sig === lastSig) return;
    lastSig = sig;
    const log = get(LOG, []), i = log.findIndex((m) => m.key === st.id);
    const prev = i >= 0 ? log[i] : null;
    const m = {
      key: st.id, at: prev ? prev.at : Date.now(),
      source: (meta && meta.source) || 'board', court: (meta && meta.court) || null,
      event: (meta && meta.event) || (st.settings.label || ''),
      type: st.settings.mode === 'singles' ? 'S' : 'D', scoring: st.settings.scoring === 'rally' ? 'RALLY' : 'SIDEOUT',
      teams: st.settings.names.slice(0, 2), players: prev && prev.edited ? prev.players : playersOf(st),
      games, winner: st.winner, uploaded: prev ? prev.uploaded : 0, edited: prev ? !!prev.edited : false
    };
    if (i >= 0) log[i] = m; else log.unshift(m);
    if (log.length > MAX) log.length = MAX;
    put(LOG, log);
  }
  // an undone final (match no longer over): drop it again
  function unrecord(id) {
    if (!id) return;
    const log = get(LOG, []), i = log.findIndex((m) => m.key === id && !m.uploaded);
    if (i >= 0) { log.splice(i, 1); put(LOG, log); lastSig = ''; }
  }

  const ids = () => get(IDS, {});                 // { NAME: { name, id } }
  function setId(name, id) {
    const k = key(name); if (!k) return false;
    const all = ids(), c = cleanId(id);
    if (!c) delete all[k]; else all[k] = { name: String(name).trim(), id: c };
    return put(IDS, all);
  }
  const idOf = (name) => { const r = ids()[key(name)]; return r ? r.id : ''; };
  const cfg = () => Object.assign({ event: '', location: '' }, get(CFG, {}));
  const setCfg = (c) => put(CFG, Object.assign(cfg(), c));

  // can this match go to DUPR? → { ok, why }
  function check(m) {
    const need = m.type === 'S' ? 1 : 2;
    for (let t = 0; t < 2; t++) for (let i = 0; i < need; i++) {
      const n = (m.players[t] || [])[i];
      if (!n) return { ok: false, why: 'names', msg: 'Add player names' };
      if (!validId(idOf(n))) return { ok: false, why: 'id', name: n, msg: 'No DUPR ID: ' + n };
    }
    const all = m.players[0].concat(m.players[1]).filter(Boolean).map((n) => idOf(n));
    if (new Set(all).size !== all.length) return { ok: false, why: 'dup', msg: 'Same DUPR ID twice' };
    if (!m.games.length || m.games.some((g) => g[0] === g[1])) return { ok: false, why: 'score', msg: 'Every game needs a winner' };
    return { ok: true };
  }

  // DUPR club match import template (Clubs → My Clubs → Matches → Add Matches → Import Matches via CSV)
  const HEAD = ['matchType', 'event', 'date',
    'playerA1', 'playerA1DuprId', 'playerA1ExternalId', 'playerA2', 'playerA2DuprId', 'playerA2ExternalId',
    'playerB1', 'playerB1DuprId', 'playerB1ExternalId', 'playerB2', 'playerB2DuprId', 'playerB2ExternalId',
    'teamAGame1', 'teamBGame1', 'teamAGame2', 'teamBGame2', 'teamAGame3', 'teamBGame3', 'teamAGame4', 'teamBGame4', 'teamAGame5', 'teamBGame5',
    'location', 'scoreType'];
  const cell = (v) => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  function csv(list) {
    const c = cfg();
    const rows = list.map((m) => {
      const p = (t, i) => (m.players[t] || [])[i] || '';
      const pl = (t, i) => { const n = p(t, i); return n ? [n, idOf(n), ''] : ['', '', '']; };
      const g = []; for (let i = 0; i < 5; i++) { const x = m.games[i]; g.push(x ? x[0] : '', x ? x[1] : ''); }
      return [m.type, m.event || c.event || defaultEvent(m), ymd(m.at)]
        .concat(pl(0, 0), pl(0, 1), pl(1, 0), pl(1, 1), g, [c.location || '', m.scoring]);
    });
    return [HEAD].concat(rows).map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }
  function defaultEvent(m) {
    const src = { open: 'Open Play', live: 'Court Matches', tour: 'Tournament', board: 'Matches' }[m.source] || 'Matches';
    return 'DinkyKong ' + src + ' ' + ymd(m.at);
  }
  function markUploaded(keys) {
    const log = get(LOG, []), s = new Set(keys), now = Date.now();
    log.forEach((m) => { if (s.has(m.key)) m.uploaded = now; });
    put(LOG, log);
  }
  function update(k, patch) { const log = get(LOG, []), m = log.find((x) => x.key === k); if (!m) return; Object.assign(m, patch); put(LOG, log); }
  function remove(k) { put(LOG, get(LOG, []).filter((m) => m.key !== k)); }

  window.PBDupr = { record, unrecord, log: () => get(LOG, []), ids, setId, idOf, cleanId, validId, cfg, setCfg, check, csv, markUploaded, update, remove, key, ymd, defaultEvent };
})();
