/* LIVE lower third ("score bug" strip, 16:2.2). Shared by the LIVE screen preview and the OBS browser source. */
(function () {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Compact, display-only summary of one court (this is what travels to OBS)
  function summary(state, index, remotes) {
    const s = state.settings;
    return {
      n: index + 1, label: s.label || '', mid: state.id || '',
      names: s.names.slice(0, 2), colors: s.colors.slice(0, 2),
      score: state.score.slice(0, 2), games: state.games.slice(0, 2),
      serving: state.matchOver || state.playForServe ? -1 : state.serving,
      pfs: !!state.playForServe,
      gameNo: state.gameNo, bestOf: s.bestOf, target: s.target,
      over: !!state.matchOver, winner: state.winner,
      call: window.PBEngine ? PBEngine.callout(state) : '',
      ev: state.lastEvent ? { t: state.lastEvent.t, type: state.lastEvent.type } : null,
      active: remotes > 0 || state.score[0] + state.score[1] + state.games[0] + state.games[1] > 0 || state.gameNo > 1
    };
  }

  // Courts to show on the strip: the active ones (or all, if none is active yet)
  function pick(list) { const a = list.filter((c) => c.active); return a.length ? a : list; }

  const FLASH = { point: 1, sideout: 1, second: 1, undo: 1, server: 1, pfs: 1, newgame: 1 };
  // team logos are saved by team name on the LIVE screen (upper-case, single spaces)
  const teamKey = (n) => String(n || '').replace(/\s+/g, ' ').trim().toUpperCase();
  const initials = (n) => teamKey(n).split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('') || '?';
  function card(c, flash, opts) {
    const tl = (t) => { const u = opts && opts.teamLogo && opts.teamLogo(c.names[t]); return u ? '<img class="lt-tlogo" src="' + esc(u) + '" alt="">' : ''; };
    const meta = c.over ? 'FINAL' : c.pfs ? 'PLAY FOR SERVE' : (c.bestOf > 1 ? 'G' + c.gameNo + ' · BO' + c.bestOf : 'TO ' + c.target);
    const row = (t) => {
      const won = c.over && c.winner === t;
      const pips = c.bestOf > 1 ? '<span class="lt-pips">' + Array.from({ length: Math.ceil(c.bestOf / 2) }, (_, i) => '<i class="' + (i < c.games[t] ? 'on' : '') + '"></i>').join('') + '</span>' : '';
      return '<div class="lt-row' + (c.serving === t ? ' srv' : '') + (won ? ' won' : '') + '" style="--c:' + esc(c.colors[t]) + '">' +
        '<span class="lt-bar"></span><span class="lt-name">' + tl(t) + '<span>' + esc(c.names[t]) + '</span></span>' + pips +
        '<span class="lt-ball" aria-hidden="true"></span><span class="lt-score">' + esc(c.score[t]) + '</span></div>';
    };
    const call = flash && c.call ? '<div class="lt-call" aria-live="polite">' + esc(c.call) + '</div>' : '';
    return '<div class="lt-court' + (call ? ' flash' : '') + '"><div class="lt-head"><b>COURT ' + c.n + (c.label ? ' - ' + esc(c.label) : '') + '</b><span>' + meta + '</span></div>' + row(0) + row(1) + call + '</div>';
  }

  // The 3-number call replaces both scores for 3 s after a score or serve change (per court, per strip)
  function flashing(el, c) {
    const seen = el._seen || (el._seen = {}), until = el._until || (el._until = {});
    const t = c.ev && c.ev.t;
    if (!(c.n in seen)) seen[c.n] = t;   // first sight: no pop-up
    else if (t && t !== seen[c.n]) {
      seen[c.n] = t;
      if (FLASH[c.ev.type] && !c.over && !c.pfs) {
        until[c.n] = Date.now() + 3000;
        clearTimeout(el._ft); el._ft = setTimeout(() => { if (el._last) render(el, el._last[0], el._last[1]); }, 3050);
      }
    }
    return (until[c.n] || 0) > Date.now();
  }
  function render(el, list, opts) {
    opts = opts || {};
    el._last = [list, opts];
    const courts = pick(list || []);
    el.style.setProperty('--n', Math.max(1, courts.length));
    el.style.setProperty('--maxw', ({ 1: '52%', 2: '74%', 3: '92%' })[courts.length] || '100%');
    el.innerHTML = '<div class="lt">' +
      '<div class="lt-brand"' + (opts.accent ? ' style="--acc:' + esc(opts.accent) + '"' : '') + '><img src="' + esc(opts.logo || ((opts.base || '') + 'icons/dinkykong-logo.png')) + '" alt=""><span><b>' + esc(opts.caption || 'DINKYKONG') + '</b><i>LIVE</i></span>' + (opts.sponsor ? '<small class="lt-sp">' + esc(opts.sponsor) + '</small>' : '') + '</div>' +
      '<div class="lt-courts">' + (courts.length ? courts.map((c) => card(c, flashing(el, c), opts)).join('') : '<div class="lt-wait">Waiting for courts…</div>') + '</div></div>';
  }

  /* Match-start and winner cards (OBS): a big card in the middle of the screen when a court starts a new
     match (both team logos, "VS") or finishes one (the winner's logo). One card at a time, queued. */
  function cards(el, list, opts) {
    opts = opts || {};
    const st = el._cs || (el._cs = { seen: {}, q: [], busy: false });
    (list || []).forEach((c) => {
      const k = c.n, prev = st.seen[k];
      st.seen[k] = { mid: c.mid, over: c.over };
      if (!prev) return;   // first sight (OBS just loaded): no card
      if (c.mid && c.mid !== prev.mid && !c.over && opts.intro !== false) st.q.push({ type: 'intro', c });
      else if (c.over && !prev.over && opts.winner !== false && (c.winner === 0 || c.winner === 1)) st.q.push({ type: 'win', c });
    });
    const next = () => {
      if (st.busy || !st.q.length) return;
      const it = st.q.shift(); st.busy = true;
      el.innerHTML = cardHtml(it, opts); el.className = 'lt-card in ' + it.type;
      setTimeout(() => { el.className = 'lt-card out ' + it.type; }, it.type === 'win' ? 7500 : 5500);
      setTimeout(() => { el.className = 'lt-card'; el.innerHTML = ''; st.busy = false; next(); }, it.type === 'win' ? 8100 : 6100);
    };
    next();
  }
  function logoHtml(name, color, opts) {
    const u = opts.teamLogo && opts.teamLogo(name);
    return u ? '<div class="lc-logo"><img src="' + esc(u) + '" alt=""></div>' : '<div class="lc-logo lc-ini" style="--c:' + esc(color) + '"><span>' + esc(initials(name)) + '</span></div>';
  }
  function cardHtml(it, opts) {
    const c = it.c, head = 'COURT ' + c.n + (c.label ? ' · ' + esc(c.label) : '');
    if (it.type === 'intro') {
      const side = (t) => '<div class="lc-side" style="--c:' + esc(c.colors[t]) + '">' + logoHtml(c.names[t], c.colors[t], opts) + '<b>' + esc(c.names[t]) + '</b></div>';
      return '<div class="lc-box"><div class="lc-head">' + head + '<i>MATCH START</i></div><div class="lc-vs">' + side(0) + '<div class="lc-x">VS</div>' + side(1) + '</div></div>';
    }
    const w = c.winner, l = 1 - w;
    const res = c.bestOf > 1 ? c.games[w] + '–' + c.games[l] + ' in games' : c.score[w] + '–' + c.score[l];
    return '<div class="lc-box" style="--c:' + esc(c.colors[w]) + '"><div class="lc-head">' + head + '<i>FINAL</i></div><div class="lc-win">' + logoHtml(c.names[w], c.colors[w], opts) +
      '<div class="lc-wt"><small>WINNER</small><b>' + esc(c.names[w]) + '</b><span>def. ' + esc(c.names[l]) + ' · ' + res + '</span></div></div></div>';
  }

  window.PBStrip = { summary, render, pick, cards, teamKey };
})();
