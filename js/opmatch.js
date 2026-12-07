/* DinkyKong Open Play — matching.
 * Picks the next game from the players waiting, by mode:
 *   fair      fewest games first, then longest wait; mixes partners and opponents
 *   balanced  like fair, but makes the two sides as even as possible by rating / level
 *   skill     games inside one skill level (players of a similar rating play together)
 *   mixed     mixed doubles: each side is one man + one woman (falls back to fair when it can't)
 *   kotc      winners stay (the court keeps its winners; challengers come from the line) — picking works like fair
 * Every mode avoids repeat partners first, then repeat opponents, and never skips a long-waiting player for long.
 * Pure functions: PBMatch.pick(line, opts) → { group: [A1, A2, B1, B2] | [A, B], ids } or null. */
(function (root) {
  'use strict';
  const LV = { 1: 850, 2: 1000, 3: 1150, 4: 1300 };
  const rating = (e) => (e.rt && e.rt > 0 ? e.rt : LV[e.lv] || 1000);
  const gp = (e) => (e.w || 0) + (e.l || 0);
  const key = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
  function rng(seed) { let s = (seed >>> 0) || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

  // the order players should get onto court: fewest games, then longest wait (earliest back in the line)
  function priority(line) {
    return line.map((e, i) => ({ e, i })).sort((a, b) => gp(a.e) - gp(b.e) || (a.e.ts || 0) - (b.e.ts || 0) || a.i - b.i).map((x) => x.e);
  }
  function combos(arr, k, start, cur, out) {
    if (cur.length === k) { out.push(cur.slice()); return; }
    for (let i = start; i <= arr.length - (k - cur.length); i++) { cur.push(arr[i]); combos(arr, k, i + 1, cur, out); cur.pop(); }
    return out;
  }
  // the 3 ways to split 4 players into two sides
  const SPLITS = [[[0, 1], [2, 3]], [[0, 2], [1, 3]], [[0, 3], [1, 2]]];

  function pick(line, o) {
    o = o || {};
    const need = o.need || 4, mode = o.mode || 'fair', hist = o.hist || { p: {}, o: {} };
    if (line.length < need) return null;
    const order = priority(line);
    const rand = rng(o.seed || 1);
    // the pool: the players who should play now, plus a few next in line to make a better game
    let pool;
    if (mode === 'skill') {
      const anchor = order[0], cands = order.slice(1, Math.min(order.length, 14));
      cands.sort((a, b) => Math.abs(rating(a) - rating(anchor)) - Math.abs(rating(b) - rating(anchor)) || order.indexOf(a) - order.indexOf(b));
      pool = [anchor].concat(cands.slice(0, need === 4 ? 6 : 3));
    } else pool = order.slice(0, Math.min(order.length, need === 4 ? 8 : 5));
    const rank = new Map(order.map((e, i) => [e.id, i]));
    let best = null;
    const subsets = combos(pool, need, 0, [], []);
    for (const g of subsets) {
      // fairness: who gets skipped. The first player in priority must always play; others cost by how far down they are.
      if (!g.includes(order[0])) continue;
      const skip = g.reduce((s, e) => s + rank.get(e.id), 0) - (need * (need - 1)) / 2;
      const splits = need === 4 ? SPLITS : [[[0], [1]]];
      for (const sp of splits) {
        const A = sp[0].map((i) => g[i]), B = sp[1].map((i) => g[i]);
        let c = skip * (mode === 'skill' ? 3 : 6);
        if (need === 4) {
          c += ((hist.p[key(A[0].id, A[1].id)] || 0) + (hist.p[key(B[0].id, B[1].id)] || 0)) * 40;
          if (o.pairs) { A.concat(B).forEach((e) => { const m = o.pairs[e.id]; if (m && g.some((x) => x.id === m)) { const same = (A.includes(e) && A.some((x) => x.id === m)) || (B.includes(e) && B.some((x) => x.id === m)); c += same ? -30 : 200; } }); }
          if (mode === 'mixed') { const mf = (S) => S.filter((e) => e.gd === 'M').length === 1 && S.filter((e) => e.gd === 'F').length === 1; c += (mf(A) ? 0 : 90) + (mf(B) ? 0 : 90); }
        }
        A.forEach((a) => B.forEach((b) => { c += (hist.o[key(a.id, b.id)] || 0) * 8; }));
        const ra = A.reduce((s, e) => s + rating(e), 0) / A.length, rb = B.reduce((s, e) => s + rating(e), 0) / B.length;
        c += Math.abs(ra - rb) * (mode === 'balanced' ? 0.25 : mode === 'skill' ? 0.08 : 0.04);
        if (mode === 'skill') { const rs = g.map(rating); c += (Math.max(...rs) - Math.min(...rs)) * 0.12; }
        c += rand() * 4;   // small shuffle so equal choices don't repeat the same way
        if (!best || c < best.c) best = { c, group: A.concat(B) };
      }
    }
    return best ? { group: best.group, ids: best.group.map((e) => e.id) } : null;
  }
  // the next few games, without changing anything
  function preview(line, o, n) {
    const out = []; let rest = line.slice(), seed = o.seed || 1;
    while (out.length < (n || 3)) { const p = pick(rest, Object.assign({}, o, { seed: seed++ })); if (!p) break; out.push(p.group); rest = rest.filter((e) => !p.ids.includes(e.id)); }
    return out;
  }
  function record(hist, group) {
    hist.p = hist.p || {}; hist.o = hist.o || {};
    const h = group.length / 2, A = group.slice(0, h), B = group.slice(h);
    if (h === 2) { hist.p[key(A[0].id, A[1].id)] = (hist.p[key(A[0].id, A[1].id)] || 0) + 1; hist.p[key(B[0].id, B[1].id)] = (hist.p[key(B[0].id, B[1].id)] || 0) + 1; }
    A.forEach((a) => B.forEach((b) => { hist.o[key(a.id, b.id)] = (hist.o[key(a.id, b.id)] || 0) + 1; }));
    return hist;
  }
  const api = { pick, preview, record, rating, priority, LV };
  root.PBMatch = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
