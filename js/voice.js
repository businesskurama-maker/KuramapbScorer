/* Scoreboard announcer: a loud female voice calls the score after every rally and announces the winner.
 * Numbers and phrases are pre-recorded clips (sounds/voice/*.mp3) so it sounds the same on every TV, laptop and tablet.
 * Custom team names are spoken with the device's own speech voice (a female one when available). */
(function () {
  // Voice packs: classic (default) · anime (anime-style hype announcer) 
  const PACKS = { classic: 'sounds/voice/', anime: 'sounds/voice-anime/' };
  // device speech for custom team names, tuned to sit near each pack
  const TTS_STYLE = { classic: { pitch: 1.08, rate: .86, male: false }, anime: { pitch: 1.45, rate: 1.02, male: false } };
  let pack = 'classic', BASE = PACKS.classic;
  const KEYS = Array.from({ length: 31 }, (_, n) => 'n' + n).concat(['g2', 'g3', 'g4', 'g5', 'sideout', 'second', 'game', 'match', 'winsgame', 'winsmatch', 'teama', 'teamb', 'servesfirst', 'pfs', 'wg_a', 'wg_b', 'wm_a', 'wm_b', 'sf_a', 'sf_b', 'timeout', 'timein', 'toss', 'to_a', 'to_b', 'gp', 'mp', 'call_out', 'call_point', 'call_kitchen']);
  // Whole score calls ("four, two, one") are single natural recordings, fetched the first time they are needed
  const pending = {};
  // a clip missing from the chosen voice pack falls back to the classic voice (never silence)
  function getAudio(path) {
    return fetch(BASE + path).then((r) => (r.ok ? r : BASE !== PACKS.classic ? fetch(PACKS.classic + path) : r)).then((r) => { if (!r.ok) throw 0; return r.arrayBuffer(); });
  }
  function fetchClip(k) {
    if (bufs[k]) return Promise.resolve(bufs[k]);
    if (pending[k]) return pending[k];
    if (!ensureCtx()) return Promise.resolve(null);
    return (pending[k] = getAudio((k[0] === 'c' ? 'c/' + k.slice(1) : k) + '.mp3')
      .then((a) => new Promise((res, rej) => ctx.decodeAudioData(a, res, rej))).then((b) => (bufs[k] = b)).catch(() => null).then((b) => { if (!b) delete pending[k]; return b; }));
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  // Sound effects (horn, ding): WebM/Opus first, MP3 as a fallback for browsers that cannot decode Opus.
  // sfxUrl() picks the file this browser can play, for the plain <audio> fallback.
  const canWebm = () => { try { return !!document.createElement('audio').canPlayType('audio/webm; codecs="opus"'); } catch (e) { return false; } };
  const sfxUrl = (name) => '/sounds/' + name + (canWebm() ? '.webm' : '.mp3');
  async function fetchSfx(name) {
    for (const ext of ['webm', 'mp3']) {
      try {
        const r = await fetch('/sounds/' + name + '.' + ext); if (!r.ok) continue;
        const a = await r.arrayBuffer();
        return await new Promise((res, rej) => ctx.decodeAudioData(a, res, rej));
      } catch (e) { /* try the next format */ }
    }
    return null;
  }
  // air horn played before a new match is called (shared by every voice pack)
  let hornBuf = null, hornP = null;
  function loadHorn() {
    if (hornBuf) return Promise.resolve(hornBuf); if (hornP) return hornP; if (!ensureCtx()) return Promise.resolve(null);
    return (hornP = fetchSfx('airhorn').then((b) => { if (b) hornBuf = b; else hornP = null; return b; }));
  }
  let ctx = null, out = null, bufs = {}, loading = null, gen = 0, active = [];
  let vbus = null, bedBus = null;
  // mixer levels, saved on this device: voice over 0–200% (default 100%), music bed 0–50% (default 10%)
  const storedVol = (k, d) => { try { const v = parseFloat(localStorage.getItem(k)); return isFinite(v) ? v : d; } catch (e) { return d; } };
  let voiceLvl = storedVol('dk.voiceVol', 1), bedLvl = storedVol('dk.bedVol', .1);
  function setVoiceVolume(v) { voiceLvl = Math.max(0, Math.min(2, +v || 0)); try { localStorage.setItem('dk.voiceVol', String(voiceLvl)); } catch (e) {} if (vbus && ctx) vbus.gain.setTargetAtTime(voiceLvl, ctx.currentTime, .02); }
  function setBedVolume(v) { bedLvl = Math.max(0, Math.min(.5, +v || 0)); try { localStorage.setItem('dk.bedVol', String(bedLvl)); } catch (e) {} if (bedBus && ctx) bedBus.gain.setTargetAtTime(bedLvl, ctx.currentTime, .02); }
  const listeners = [];
  // extra push for the calls players must hear across the court
  const BOOST = { call_out: 1.8, call_point: 1.8, call_kitchen: 1.8, mp: 1.8, gp: 1.5, sideout: 1.7, second: 1.5, teama: 1.3, teamb: 1.3, to_a: 1.3, to_b: 1.3, sf_a: 1.3, sf_b: 1.3, wg_a: 1.2, wg_b: 1.2, wm_a: 1.2, wm_b: 1.2 };
  function dest(key) { if (!BOOST[key]) return out; const g = ctx.createGain(); g.gain.value = BOOST[key]; g.connect(out); return g; }

  function ensureCtx() {
    if (ctx || !AC) return ctx;
    ctx = new AC();
    // LOUD chain (measured ≈ +4 dB over the old one, without its hard clipping):
    // strong compressor lifts the quiet parts of every word → makeup gain → soft tanh saturator → trim
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -34; comp.knee.value = 6; comp.ratio.value = 12; comp.attack.value = .002; comp.release.value = .12;
    const gain = ctx.createGain(); gain.gain.value = 4.5;
    const sat = ctx.createWaveShaper(); { const n = 2048, c = new Float32Array(n), k = 2; for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); } sat.curve = c; sat.oversample = '4x'; }
    const trim = ctx.createGain(); trim.gain.value = .94;
    comp.connect(gain); gain.connect(sat); sat.connect(trim); trim.connect(ctx.destination);
    // voice goes through its own volume (vbus) into the compressor; the music bed has its own volume and skips the compressor
    vbus = ctx.createGain(); vbus.gain.value = voiceLvl; vbus.connect(comp); out = vbus;
    bedBus = ctx.createGain(); bedBus.gain.value = bedLvl; bedBus.connect(ctx.destination);
    // Keep-alive: TVs (HDMI), soundbars and Bluetooth speakers put their audio to sleep after a few seconds of digital
    // silence and need a moment to wake up — which swallowed the FIRST number of a score call. A far-below-hearing
    // signal (≈ −72 dB at 30 Hz) keeps the output awake while the scoreboard is open.
    try { const ka = ctx.createOscillator(), kg = ctx.createGain(); ka.type = 'sine'; ka.frequency.value = 30; kg.gain.value = .00025; ka.connect(kg); kg.connect(ctx.destination); ka.start(); } catch (e) {}
    ctx.onstatechange = () => listeners.forEach((f) => f());
    return ctx;
  }
  /* Self-healing audio: TVs and laptops can suspend, interrupt or freeze the audio engine (screen saver, HDMI/Bluetooth
     output change, tab in background). Before, that silenced the voice for good. Now we resume it, and if it stays
     dead we build a fresh audio engine and carry on with the clips already loaded. */
  let lastT = -1, stallN = 0;
  function rebuild() {
    const old = ctx; ctx = null; out = null;
    try { old && old.close && old.close().catch(() => {}); } catch (e) {}
    ensureCtx(); lastT = -1; stallN = 0;
    listeners.forEach((f) => f());
  }
  const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
  async function wake() {
    if (!AC) return false;
    if (!ctx || ctx.state === 'closed') rebuild();
    if (ctx.state !== 'running') { try { await withTimeout(ctx.resume(), 900); } catch (e) {} }
    if (ctx.state !== 'running') { rebuild(); try { await withTimeout(ctx.resume(), 900); } catch (e) {} }
    return ctx.state === 'running';
  }
  setInterval(() => {   // watchdog: a "running" engine whose clock stopped is frozen
    if (!ctx) return;
    if (ctx.state === 'running' && document.visibilityState === 'visible') {
      if (ctx.currentTime === lastT) { if (++stallN >= 2) rebuild(); } else stallN = 0;
      lastT = ctx.currentTime;
    } else if (ctx.state !== 'closed') { ctx.resume().catch(() => {}); }
  }, 4000);
  ['visibilitychange', 'focus', 'pageshow', 'online'].forEach((e) => (e === 'visibilitychange' ? document : window).addEventListener(e, () => { if (ctx && document.visibilityState !== 'hidden' && ctx.state !== 'running') ctx.resume().catch(() => {}); }));
  // Chrome's speech engine can hang (stops after ~15 s or gets stuck "speaking"); keep it awake
  setInterval(() => { try { if (window.speechSynthesis && speechSynthesis.speaking) { speechSynthesis.resume(); } } catch (e) {} }, 5000);

  let loadedAt = 0;
  function load() {
    // retry clips that failed (offline, decoder hiccup) at most every 30 s
    if (loading && Date.now() - loadedAt > 30000 && KEYS.some((k) => !bufs[k])) loading = null;
    if (loading) return loading;
    loadedAt = Date.now();
    if (!ensureCtx()) return (loading = Promise.resolve());
    loading = Promise.all(KEYS.map((k) => getAudio(k + '.mp3')
      .then((a) => new Promise((res, rej) => ctx.decodeAudioData(a, res, rej))).then((b) => { bufs[k] = b; }).catch(() => {})));
    return loading;
  }
  // One audio element for sound-effect fallbacks. It is primed on the first tap, so the browser lets it play later
  // (a brand-new element created during a score update is blocked on some tablets). Falls back to MP3 if WebM fails.
  let sfxEl = null, primed = false;
  function sfxElement() { if (!sfxEl) sfxEl = new Audio(); return sfxEl; }
  function primeSfx() {
    if (primed) return; primed = true;
    try { const a = sfxElement(); a.muted = true; a.src = sfxUrl('airhorn'); const p = a.play(); if (p && p.then) p.then(() => { a.pause(); a.muted = false; }, () => { a.muted = false; }); } catch (e) {}
  }
  function playSfxEl(name, vol) {
    try {
      const a = sfxElement(); a.muted = false; a.volume = vol; let alt = false;
      a.onerror = () => { if (alt) return; alt = true; a.src = '/sounds/' + name + '.mp3'; const q = a.play(); if (q && q.catch) q.catch(() => {}); };
      a.src = sfxUrl(name); const p = a.play(); if (p && p.catch) p.catch(() => {});
    } catch (e) {}
  }
  function unlock() {
    primeSfx(); startBed();
    ensureCtx(); if (ctx && ctx.state !== 'running') { if (ctx.state === 'closed') rebuild(); ctx.resume().catch(() => {}); }
    load(); loadHorn(); loadDing(); loadPop(); loadBed();
    try { if (window.speechSynthesis && !unlock.tts) { unlock.tts = true; const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } } catch (e) {}
  }
  ['pointerdown', 'touchstart', 'keydown', 'click'].forEach((e) => document.addEventListener(e, unlock, { capture: true, passive: true }));

  const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
  function stopAll() {
    active.forEach((s) => { try { s.stop(); } catch (e) {} }); active = [];
    try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {}
  }

  // Female speech voice for team names (device voices differ, so pick by common female voice names)
  const FEMALE = /female|woman|samantha|victoria|karen|moira|tessa|fiona|serena|ava|allison|susan|zira|aria|jenny|michelle|hazel|libby|sonia|natasha|catherine|kate|google us english|google uk english female/i;
  const MALE = /\bmale\b|david|mark|daniel|alex|fred|george|guy|ryan|christopher|eric|james|google uk english male/i;
  function pickVoice() {
    if (!window.speechSynthesis) return null;
    const vs = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang));
    if (TTS_STYLE[pack].male) { const m = vs.find((v) => /google uk english male/i.test(v.name)) || vs.find((v) => MALE.test(v.name) && !/female/i.test(v.name)); if (m) return m; }
    // Chrome's "Google US/UK English" voices are the clearest and loudest at full volume — use them first
    // Edge's "Natural" (neural) voices are the clearest of all, then Chrome's Google voices
    return vs.find((v) => /natural|neural/i.test(v.name) && /aria|jenny|ava|emma|michelle|sonia|libby|natasha|clara/i.test(v.name)) || vs.find((v) => /natural|neural/i.test(v.name) && !/\bmale\b/i.test(v.name.replace(/female/i, ''))) || vs.find((v) => /google (us|uk) english/i.test(v.name) && !/\bmale\b/i.test(v.name)) || vs.find((v) => FEMALE.test(v.name) && !/male(?!.*female)/i.test(v.name.replace(/female/i, ''))) || vs.find((v) => FEMALE.test(v.name)) || vs[0] || null;
  }
  if (window.speechSynthesis) { try { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => {}; } catch (e) {} }
  let it_rate = 0;
  function speakTTS(text, rate) {
    it_rate = rate || 0;
    return new Promise((resolve) => {
      if (!window.speechSynthesis) return resolve(false);
      try {
        const u = new SpeechSynthesisUtterance(text); const v = pickVoice();
        if (v) u.voice = v; u.lang = (v && v.lang) || 'en-US'; u.rate = it_rate || TTS_STYLE[pack].rate; u.pitch = it_rate ? Math.min(TTS_STYLE[pack].pitch, 1.02) : TTS_STYLE[pack].pitch; u.volume = 1;   // speech volume is capped at 1 by browsers
        let done = false; const fin = (ok) => { if (!done) { done = true; resolve(ok); } };
        u.onend = () => fin(true); u.onerror = () => fin(false);
        const go = () => { try { speechSynthesis.resume(); speechSynthesis.speak(u); } catch (e) { fin(false); } };
        if (speechSynthesis.speaking || speechSynthesis.pending) { speechSynthesis.cancel(); setTimeout(go, 120); } else setTimeout(go, 60);
        setTimeout(() => fin(true), 1200 + text.length * 160);
      } catch (e) { resolve(false); }
    });
  }

  let lastEnd = -10, noiseBuf = null;
  function wakeBreath(t, d = .5) {
    try {
      if (!noiseBuf || noiseBuf.sampleRate !== ctx.sampleRate) { const n = Math.floor(ctx.sampleRate * .6); noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; }
      const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = noiseBuf; src.loop = d > .6; bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = .7;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.006, t + .12); g.gain.setValueAtTime(.006, t + d - .13); g.gain.linearRampToValueAtTime(0, t + d);
      src.connect(bp); bp.connect(g); g.connect(ctx.destination); src.start(t); src.stop(t + d + .05); active.push(src);
    } catch (e) {}
  }
  // Low background bed (10% of the voice level) that loops under the announcements, so Bluetooth speakers
  // stay awake between calls instead of sleeping and waking for every score.
  let bedBuf = null, bedBufCtx = null, bedP = null, bedSrc = null, bedCtx = null;
  function loadBed() {
    if (!ensureCtx()) return Promise.resolve(null);
    if (bedBuf && bedBufCtx === ctx) return Promise.resolve(bedBuf);
    if (bedP && bedP.ctx === ctx) return bedP.p;
    const p = fetchSfx('bed').then((b) => { if (b) { bedBuf = b; bedBufCtx = ctx; } return b; });
    bedP = { ctx, p }; return p;
  }
  async function startBed() {
    if (!AC) return;
    const b = await loadBed(); if (!b || !ctx || !out || !bedBus) return;
    if (bedSrc && bedCtx === ctx) return;
    try { if (bedSrc) bedSrc.stop(); } catch (e) {}
    const src = ctx.createBufferSource();
    src.buffer = b; src.loop = true;
    src.connect(bedBus); src.start();
    bedSrc = src; bedCtx = ctx;
  }
  // short ding played before a score update, so the speaker is awake before the first number
  let dingBuf = null, dingP = null;
  function loadDing() {
    if (dingBuf) return Promise.resolve(dingBuf); if (dingP) return dingP; if (!ensureCtx()) return Promise.resolve(null);
    return (dingP = fetchSfx('ding').then((b) => { if (b) dingBuf = b; else dingP = null; return b; }));
  }
  // short pop played before each score call (points, side-outs, second server)
  let popBuf = null, popP = null;
  function loadPop() {
    if (popBuf) return Promise.resolve(popBuf); if (popP) return popP; if (!ensureCtx()) return Promise.resolve(null);
    return (popP = fetchSfx('pop').then((b) => { if (b) popBuf = b; else popP = null; return b; }));
  }
  // items: clip key | { gap: seconds } | { tts: 'Name', fallback: 'teama' } | { ding: true } | { pop: true }
  async function say(items) {
    const my = ++gen; stopAll();
    await withTimeout(load(), 8000); if (my !== gen) return;
    const was = ctx && ctx.state === 'running';
    await wake(); if (my !== gen || !ctx) return;
    startBed();
    // a little lead-in so the first word is never clipped (longer when the audio engine just woke up)
    let t = ctx.currentTime + (was ? .12 : .4);
    // Bluetooth speakers mute their amplifier during silence and fade back in when sound arrives — that ate the first
    // number. After a quiet spell, send a very soft "wake" breath (about −44 dB, faded in and out) and start talking
    // once the speaker is awake.
    // score calls (pop / ding) always get a longer soft breath first, so the speaker is awake before the first number
    const scoreCall = items.some((it) => it && (it.pop || it.ding));
    if (scoreCall) { wakeBreath(t, 1.2); t += 1.2; }
    else if (ctx.currentTime - lastEnd > 2.5) { wakeBreath(t); t += .5; }
    for (const it of items) {
      if (my !== gen) return;
      if (typeof it === 'string') {
        let b = bufs[it];
        if (!b) { b = await fetchClip(it); if (my !== gen) return; if (!b) { if (it[0] === 'c') { const fb = it.slice(1).split('-').map((x) => 'n' + x); for (const k of fb) { const bb = bufs[k]; if (!bb) continue; const src = ctx.createBufferSource(); src.buffer = bb; src.connect(out); t = Math.max(t, ctx.currentTime + .03); src.start(t); active.push(src); t += bb.duration + .12; } } continue; } t = Math.max(t, ctx.currentTime + .03); }
        const src = ctx.createBufferSource(); src.buffer = b; src.connect(dest(it)); src.start(t); active.push(src);
        t += b.duration + .12;
      } else if (it.gap) t += it.gap;
      else if (it.horn) {   // air horn before a new match
        const hb = await loadHorn(); if (my !== gen) return;
        if (hb) { t = Math.max(t, ctx.currentTime + .03); const src = ctx.createBufferSource(); src.buffer = hb; const g = ctx.createGain(); g.gain.value = .55; src.connect(g); g.connect(out); src.start(t); active.push(src); t += hb.duration + .25; }
        else playSfxEl('airhorn', .6);
      }
      else if (it.pop) {   // pop before a point, side-out or second-server call
        const pb = await loadPop(); if (my !== gen) return;
        if (pb) { t = Math.max(t, ctx.currentTime + .03); const src = ctx.createBufferSource(); src.buffer = pb; const g = ctx.createGain(); g.gain.value = 1; src.connect(g); g.connect(out); src.start(t); active.push(src); t += pb.duration; }
        else { playSfxEl('pop', 1); t += .2; }
      }
      else if (it.ding) {   // ding before the final match score
        const db = await loadDing(); if (my !== gen) return;
        if (db) { t = Math.max(t, ctx.currentTime + .03); const src = ctx.createBufferSource(); src.buffer = db; const g = ctx.createGain(); g.gain.value = 1; src.connect(g); g.connect(out); src.start(t); active.push(src); t += db.duration; }
        else { playSfxEl('ding', 1); t += 2.2; }
      }
      else if (it.chime) {   // two-tone "ding-dong" before an announcement
        t = Math.max(t, ctx.currentTime + .03);
        [[1046.5, 0], [784, .32]].forEach(([f, d]) => {
          const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = f;
          g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(.5, t + d + .02); g.gain.exponentialRampToValueAtTime(.001, t + d + .9);
          o.connect(g); g.connect(out); o.start(t + d); o.stop(t + d + 1); active.push(o);
        });
        t += 1.25;
      }
      else if (it.tts) {
        await sleep((t - ctx.currentTime) * 1000); if (my !== gen) return;
        const ok = await speakTTS(it.tts, it.rate);
        if (my !== gen) return;
        t = ctx.currentTime + .05;
        if (!ok && it.fallback && bufs[it.fallback]) { const src = ctx.createBufferSource(); src.buffer = bufs[it.fallback]; src.connect(out); src.start(t); active.push(src); t += bufs[it.fallback].duration + .05; }
      }
    }
    lastEnd = Math.max(lastEnd, t);
    await sleep((t - ctx.currentTime) * 1000);   // resolves when everything has been spoken
    return my === gen;
  }
  const num = (n) => 'n' + Math.max(0, Math.min(30, n | 0));
  // "4-2-1" -> one natural clip; scores past 21 fall back to single numbers
  const callItems = (call) => { const p = String(call || '').split('-').filter((x) => x !== '').map(Number); if (!p.length) return []; if (p.every((x) => x >= 0 && x <= 21) && (p.length === 2 || (p.length === 3 && p[2] >= 1 && p[2] <= 2))) return ['c' + p.join('-')]; return p.map(num); };
  const prefetch = (call) => { const it = callItems(call); if (it.length === 1) fetchClip(it[0]); };

  // switch voice pack: drop the old clips, load the new ones (each pack is its own folder)
  function setPack(p) {
    p = PACKS[p] ? p : 'classic'; if (p === pack) return;
    pack = p; BASE = PACKS[p]; stopAll();
    bufs = {}; for (const k in pending) delete pending[k]; loading = null; loadedAt = 0;
    if (ctx) load();
  }
  window.PBVoice = { setVoiceVolume, setBedVolume, get voiceVolume() { return voiceLvl; }, get bedVolume() { return bedLvl; }, setPack, get pack() { return pack; }, PACKS: Object.keys(PACKS),
    say, num, callItems, unlock, load, prefetch,
    ready: () => !!ctx && ctx.state === 'running',
    supported: !!AC,
    onState: (f) => listeners.push(f)
  };
})();

// mixer sliders on the scoreboard page (index.html): voice over volume and music bed volume
function bindMix() {
  const v = document.getElementById('voiceVol'), b = document.getElementById('bedVol'); if (!v || !b) return;
  const vl = document.getElementById('voiceVolV'), bl = document.getElementById('bedVolV');
  v.value = Math.round(window.PBVoice.voiceVolume * 100); b.value = Math.round(window.PBVoice.bedVolume * 100);
  const show = () => { if (vl) vl.textContent = v.value + '%'; if (bl) bl.textContent = b.value + '%'; };
  v.addEventListener('input', () => { window.PBVoice.setVoiceVolume(v.value / 100); show(); });
  b.addEventListener('input', () => { window.PBVoice.setBedVolume(b.value / 100); show(); });
  show();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindMix); else bindMix();
