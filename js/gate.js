/* DinkyKong profile gate: every signed-in user (player, coach, court owner, scorer, LIVE OBS operator) finishes
 * their profile — name + their own photo or one of the 15 DKP avatars — before using the app.
 * Load after config.js + auth.js. Uses PBMedia (media.js) for photo uploads; loads it on demand. */
(function () {
  'use strict';
  if (window.PBGate) return;
  const AV = Array.from({ length: 15 }, (_, i) => '/icons/av/av' + (i + 1) + '.webp');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let member = null, checkedFor = null, open = false;
  const waiters = [];

  const css = `
.dkg { position: fixed; inset: 0; z-index: 2147483000; display: grid; place-items: center; padding: 18px; background: rgba(3,6,16,.78); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px); font-family: 'Plus Jakarta Sans', 'Inter', system-ui, sans-serif; color: #f4f7fd; overflow-y: auto; }
.dkg-card { width: min(560px, 100%); max-height: calc(100dvh - 36px); overflow-y: auto; padding: 26px 24px 22px; border-radius: 26px; background: linear-gradient(160deg, #111a35, #0a1124); border: 1px solid rgba(255,255,255,.12); box-shadow: 0 30px 90px rgba(0,0,0,.6); }
.dkg-top { display: flex; align-items: center; gap: 12px; margin-bottom: 6px; } .dkg-top img { width: 44px; height: 44px; object-fit: contain; }
.dkg-top small { font-size: 11.5px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; color: #39ff14; }
.dkg h2 { margin: 2px 0 0; font-size: 24px; line-height: 1.15; letter-spacing: -.01em; }
.dkg p.dkg-sub { margin: 8px 0 16px; color: #aeb8d3; font-size: 14px; line-height: 1.45; }
.dkg-me { display: flex; align-items: center; gap: 16px; padding: 14px; border-radius: 18px; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.08); margin-bottom: 16px; }
.dkg-me .dkg-face { width: 84px; height: 84px; border-radius: 50%; flex: none; object-fit: cover; background: #1a2340; border: 3px solid #39ff14; box-shadow: 0 0 0 4px rgba(57,255,20,.15); }
.dkg-me .dkg-face.none { border-style: dashed; border-color: rgba(255,255,255,.3); box-shadow: none; }
.dkg-me label { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; font-size: 12px; font-weight: 700; color: #aeb8d3; letter-spacing: .04em; }
.dkg-me input { width: 100%; min-width: 0; text-transform: none !important; letter-spacing: 0; height: 46px; border-radius: 12px; border: 1px solid rgba(255,255,255,.16); background: #0b1226; color: #fff; font: inherit; font-size: 16px; font-weight: 600; padding: 0 14px; }
.dkg-me input:focus { outline: none; border-color: #39ff14; }
.dkg-h { display: flex; justify-content: space-between; align-items: baseline; margin: 4px 0 10px; font-size: 13px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: #dfe6f6; }
.dkg-h small { font-weight: 600; letter-spacing: 0; text-transform: none; color: #7f8aa8; }
.dkg-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(76px, 1fr)); gap: 10px; }
.dkg-grid button { position: relative; aspect-ratio: 1; border-radius: 50%; padding: 0; border: 3px solid transparent; background: #141c36; cursor: pointer; overflow: visible; transition: transform .12s, border-color .12s; }
.dkg-grid button img { width: 100%; height: 100%; object-fit: cover; display: block; border-radius: 50%; }
.dkg-grid button:hover { transform: scale(1.05); } .dkg-grid button.on { border-color: #39ff14; box-shadow: 0 0 0 3px rgba(57,255,20,.25); }
.dkg-grid button.on::after { content: '✓'; position: absolute; right: -6px; bottom: -6px; z-index: 2; width: 26px; height: 26px; border-radius: 50%; background: #39ff14; color: #041400; font: 900 14px/26px system-ui; text-align: center; border: 3px solid #0c1329; box-shadow: 0 2px 8px rgba(0,0,0,.5); }
.dkg-grid { padding: 4px 6px 6px 2px; }
.dkg-grid .dkg-up { font-size: 10.5px !important; text-transform: none; letter-spacing: 0; display: grid; place-items: center; border: 2px dashed rgba(255,255,255,.35); background: rgba(255,255,255,.04); color: #fff; font-size: 11px; font-weight: 800; line-height: 1.2; text-align: center; }
.dkg-grid .dkg-up span { display: block; font-size: 20px; margin-bottom: 2px; }
.dkg-go { width: 100%; height: 54px; margin-top: 18px; border: 0; border-radius: 16px; background: linear-gradient(90deg, #39ff14, #22d3ee); color: #041400; font: inherit; font-size: 17px; font-weight: 900; cursor: pointer; }
.dkg-go:disabled { opacity: .45; cursor: not-allowed; }
.dkg-foot { display: flex; justify-content: space-between; align-items: center; margin-top: 12px; font-size: 12.5px; color: #7f8aa8; }
.dkg-foot button { border: 0; background: none; color: #aeb8d3; font: inherit; font-weight: 700; text-decoration: underline; cursor: pointer; padding: 4px; }
.dkg-err { min-height: 18px; margin-top: 10px; font-size: 13px; font-weight: 700; color: #ff7a8f; text-align: center; }
@media (max-width: 420px) { .dkg-card { padding: 20px 16px 18px; } .dkg-grid { grid-template-columns: repeat(5, 1fr); gap: 8px; } .dkg-me .dkg-face { width: 70px; height: 70px; } }
`;
  function injectCss() { if (document.getElementById('dkgCss')) return; const s = document.createElement('style'); s.id = 'dkgCss'; s.textContent = css; document.head.appendChild(s); }
  function loadMedia() {
    if (window.PBMedia) return Promise.resolve();
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = '/js/media.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  }
  const done = (m) => !!(m && m.profile_done_at && m.avatar_url && String(m.name || '').trim());

  async function check() {
    const sb = PBAuth.client, u = PBAuth.user;
    if (!sb || !u) { member = null; checkedFor = null; return null; }
    if (checkedFor === u.id && done(member)) return member;
    const { data, error } = await sb.from('dk_members').select('id,name,handle,avatar_url,profile_done_at').eq('id', u.id).maybeSingle();
    if (error) return null;   // offline or a hiccup: never lock someone out because of the network
    member = data || null; checkedFor = u.id;
    if (!done(member)) show();
    else flush();
    return member;
  }
  function flush() { while (waiters.length) waiters.shift()(member); }

  function show() {
    if (open) return; open = true; injectCss();
    const u = PBAuth.user, prof = PBAuth.profile || {};
    const google = (u && u.user_metadata && (u.user_metadata.avatar_url || u.user_metadata.picture)) || prof.avatar_url || null;
    const cur = member && member.avatar_url;
    let pick = cur && (/\/icons\/av\/av\d+\.webp/.test(cur) || /dk-social/.test(cur)) ? cur : null;
    const own = [];   // photos the user can keep: one they uploaded earlier, then the Google account photo
    if (cur && !/\/icons\/av\//.test(cur)) own.push(cur);
    if (google && own.indexOf(google) < 0) own.push(google);
    const name = (member && member.name) || prof.full_name || (u && u.user_metadata && (u.user_metadata.full_name || u.user_metadata.name)) || '';
    const el = document.createElement('div'); el.className = 'dkg'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    el.innerHTML = '<div class="dkg-card"><div class="dkg-top"><img src="/icons/dinkykong-logo.png" alt=""><div><small>One quick step</small><h2>Finish your DinkyKong profile</h2></div></div>'
      + '<p class="dkg-sub">Pick your photo or a DKP avatar — it shows on scoreboards, open play courts, bookings and your coach page.</p>'
      + '<div class="dkg-me"><img class="dkg-face' + (pick ? '' : ' none') + '" id="dkgFace" src="' + esc(pick || '/icons/av/av1.webp') + '" alt="" referrerpolicy="no-referrer"><label>Your name<input id="dkgName" maxlength="40" autocomplete="name" value="' + esc(name) + '" placeholder="e.g. Archie Omega"></label></div>'
      + '<div class="dkg-h">Your photo</div><div class="dkg-grid" id="dkgOwn"><button type="button" class="dkg-up" id="dkgUp"><div><span>📷</span>Upload<br>photo</div></button>'
      + own.map((x) => '<button type="button" data-u="' + esc(x) + '"' + (x === pick ? ' class="on"' : '') + '><img src="' + esc(x) + '" alt="" referrerpolicy="no-referrer"></button>').join('') + '</div>'
      + '<div class="dkg-h" style="margin-top:16px">Or a DKP avatar <small>15 to choose from</small></div><div class="dkg-grid" id="dkgAv">'
      + AV.map((x, i) => '<button type="button" data-u="' + x + '"' + (x === pick ? ' class="on"' : '') + ' aria-label="Avatar ' + (i + 1) + '"><img src="' + x + '" alt="" loading="lazy"></button>').join('') + '</div>'
      + '<div class="dkg-err" id="dkgErr"></div><button type="button" class="dkg-go" id="dkgGo">Save &amp; continue</button>'
      + '<div class="dkg-foot"><span>Signed in as ' + esc((u && u.email) || '') + '</span><button type="button" id="dkgOut">Sign out</button></div></div>';
    document.body.appendChild(el);
    const $ = (id) => el.querySelector('#' + id);
    const sel = (url) => { pick = url; const f = $('dkgFace'); f.src = url; f.classList.remove('none'); el.querySelectorAll('[data-u]').forEach((b) => b.classList.toggle('on', b.dataset.u === url)); valid(); };
    const valid = () => { $('dkgGo').disabled = !(pick && $('dkgName').value.trim().length >= 2); };
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-u]'); if (b) sel(b.dataset.u); });
    $('dkgName').addEventListener('input', valid); valid();
    $('dkgUp').onclick = async () => {
      $('dkgErr').textContent = '';
      try {
        await loadMedia(); $('dkgUp').disabled = true; $('dkgUp').innerHTML = '<div><span>⏳</span>Uploading…</div>';
        const url = await PBMedia.pickAndUpload(PBAuth.client, PBAuth.user.id, 'avatar', { max: 512, square: true });
        if (url) {
          const b = document.createElement('button'); b.type = 'button'; b.dataset.u = url; b.innerHTML = '<img src="' + esc(url) + '" alt="">';
          $('dkgUp').after(b); sel(url);
        }
      } catch (err) { $('dkgErr').textContent = 'Couldn’t upload that photo — try another one, or pick an avatar.'; }
      $('dkgUp').disabled = false; $('dkgUp').innerHTML = '<div><span>📷</span>Upload<br>photo</div>';
    };
    $('dkgOut').onclick = async () => { try { await PBAuth.signOut(); } catch (e) {} location.reload(); };
    $('dkgGo').onclick = async () => {
      const nm = $('dkgName').value.trim().replace(/\s+/g, ' ');
      if (nm.length < 2 || !pick) return valid();
      $('dkgGo').disabled = true; $('dkgErr').textContent = '';
      const sb = PBAuth.client, now = new Date().toISOString();
      let r;
      if (member) r = await sb.from('dk_members').update({ name: nm, avatar_url: pick, profile_done_at: now, updated_at: now }).eq('id', PBAuth.user.id).select('id,name,handle,avatar_url,profile_done_at').single();
      else {
        const base = nm.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 18) || 'player';
        for (let i = 0; i < 4; i++) {
          r = await sb.from('dk_members').insert({ id: PBAuth.user.id, name: nm, handle: base + '_' + Math.floor(1000 + Math.random() * 9000), avatar_url: pick, profile_done_at: now }).select('id,name,handle,avatar_url,profile_done_at').single();
          if (!r.error || !/handle/.test(r.error.message || '')) break;
        }
        if (r.error && /duplicate key|already exists|dk_members_pkey/.test(r.error.message || '')) r = await sb.from('dk_members').update({ name: nm, avatar_url: pick, profile_done_at: now, updated_at: now }).eq('id', PBAuth.user.id).select('id,name,handle,avatar_url,profile_done_at').single();
      }
      if (r.error) { $('dkgGo').disabled = false; $('dkgErr').textContent = 'Couldn’t save — check the internet connection and try again.'; return; }
      member = r.data; try { localStorage.setItem('dk.guest.me', JSON.stringify({ name: nm, pic: pick })); } catch (e) {}
      el.remove(); open = false; flush();
      try { window.dispatchEvent(new CustomEvent('dk-profile', { detail: member })); } catch (e) {}
      location.reload();   // every page re-reads the profile, so the new name and avatar show everywhere
    };
  }

  /* public: PBGate.ready() resolves once the signed-in user has a finished profile (immediately when signed out) */
  window.PBGate = {
    AVATARS: AV,
    ready() { if (!PBAuth.user || done(member)) return Promise.resolve(member); return new Promise((r) => waiters.push(r)); },
    check
  };
  function boot() {
    if (!window.PBAuth) return;
    PBAuth.init().then(() => check()).catch(() => {});
    PBAuth.onChange(() => { const u = PBAuth.user; if (!u) { member = null; checkedFor = null; return; } if (checkedFor !== u.id) { checkedFor = null; check(); } });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
