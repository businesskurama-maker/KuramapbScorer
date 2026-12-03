// dupr: DinkyKong ⇄ DUPR Partner API (RaaS).
// Inactive until the DUPR keys are saved as Edge Function secrets and the admin switches DUPR on.
//   secrets: DUPR_CLIENT_KEY, DUPR_CLIENT_SECRET   (optional: DUPR_PATHS = JSON to override any API path below)
// actions (POST JSON { action, ... }):
//   config            → public: is DUPR connect available, environment, Base64 client key for DUPR's login iframe
//   link              → signed-in member: { userToken, refreshToken } from DUPR's login iframe; verified with DUPR, then saved
//   unlink            → signed-in member: disconnect DUPR
//   flush             → cron (key) or admin: send ready ranked matches to DUPR, delete undone ones
//   register-webhook  → admin: register the rating webhook and subscribe every connected member
// Player DUPR IDs only ever come from DUPR's own login (never typed in), as DUPR requires.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const ORIGINS = ['https://dinkykong.pro', 'https://www.dinkykong.pro', 'https://kuramapbscorer.vercel.app'];
const HOSTS = {
  uat: { partner: 'https://uat.mydupr.com/api', user: 'https://api.uat.dupr.gg', login: 'https://uat.dupr.gg/login-external-app/' },
  prod: { partner: 'https://prod.mydupr.com/api', user: 'https://api.dupr.gg', login: 'https://dashboard.dupr.com/login-external-app/' }
};
// Paths from DUPR's Swagger (Authentication/login, Match/saveMatch, Match/deleteMatch, ApiRegistration/register,
// Users/subscribeUserWebhookEvent, Public/getBasicInfo, Subscriptions/getSubscriptions, Auth/refreshAccessToken).
// Confirm them against the Swagger pages when the keys arrive; any of them can be overridden with the DUPR_PATHS secret.
const PATHS: Record<string, string> = Object.assign({
  token: '/auth/v1.0/token',
  matchCreate: '/match/v1.0/create',
  matchDelete: '/match/v1.0/delete',
  webhookRegister: '/v1.0/webhook',
  subscribe: '/user/v1.0/webhook/subscribe',
  unsubscribe: '/user/v1.0/webhook/unsubscribe',
  basicInfo: '/public/getBasicInfo',
  entitlements: '/subscriptions/v1.0/user',
  refresh: '/auth/v1.0/refresh'
}, (() => { try { return JSON.parse(Deno.env.get('DUPR_PATHS') || '{}'); } catch { return {}; } })());

const KEY = Deno.env.get('DUPR_CLIENT_KEY') || '', SECRET = Deno.env.get('DUPR_CLIENT_SECRET') || '';
const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const b64 = (s: string) => btoa(s);
const unwrap = (j: any) => (j && typeof j === 'object' && 'result' in j ? j.result : j);

function cors(req: Request) {
  const o = req.headers.get('origin') || '';
  return { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0], 'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', Vary: 'Origin' };
}
async function settings() { const { data } = await sb.from('dk_dupr_settings').select('*').eq('id', 1).single(); return data; }
async function member(req: Request) {
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt) return null;
  const { data } = await sb.auth.getUser(jwt);
  return data && data.user ? data.user : null;
}
async function isAdmin(uid: string) { const { data } = await sb.from('profiles').select('is_admin').eq('id', uid).maybeSingle(); return !!(data && data.is_admin); }

// partner token: valid 1 hour, cached per function instance
let ptok = { v: '', until: 0, env: '' };
async function partnerToken(env: 'uat' | 'prod') {
  if (ptok.v && ptok.env === env && Date.now() < ptok.until) return ptok.v;
  const r = await fetch(HOSTS[env].partner + PATHS.token, { method: 'POST', headers: { 'x-authorization': b64(KEY + ':' + SECRET), 'Content-Type': 'application/json' }, body: '{}' });
  const j = await r.json().catch(() => ({}));
  const t = unwrap(j);
  const tok = (t && (t.token || t.accessToken || t.access_token)) || (typeof t === 'string' ? t : '');
  if (!r.ok || !tok) throw new Error('DUPR sign-in failed (' + r.status + ')');
  ptok = { v: tok, until: Date.now() + 50 * 60e3, env };
  return tok;
}
async function partner(env: 'uat' | 'prod', path: string, method: string, body?: unknown) {
  const r = await fetch(HOSTS[env].partner + path, { method, headers: { Authorization: 'Bearer ' + await partnerToken(env), 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j };
}
async function userApi(env: 'uat' | 'prod', path: string, token: string, method = 'GET', body?: unknown) {
  const r = await fetch(HOSTS[env].user + path, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j: unwrap(j) };
}
// rating numbers live under slightly different names across DUPR payloads: find them defensively
function pickRating(o: any, kind: 'double' | 'single'): number | null {
  if (!o || typeof o !== 'object') return null;
  for (const [k, v] of Object.entries(o)) {
    if (k.toLowerCase().includes(kind) && !k.toLowerCase().includes('verified') && !k.toLowerCase().includes('provisional')) {
      const n = typeof v === 'object' && v ? Number((v as any).rating ?? (v as any).value) : Number(v);
      if (Number.isFinite(n) && n > 1 && n < 9) return Math.round(n * 1000) / 1000;
    }
  }
  for (const k of ['ratings', 'rating', 'stats']) { const r = pickRating((o as any)[k], kind); if (r != null) return r; }
  return null;
}
function hasBasic(ent: any) {
  try { return JSON.stringify(ent || {}).includes('BASIC_L1'); } catch { return true; }
}

Deno.serve(async (req) => {
  const h = cors(req);
  const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: h });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  let body: any = {};
  try { body = req.method === 'POST' ? await req.json() : {}; } catch { body = {}; }
  const cfg = await settings();
  const env: 'uat' | 'prod' = cfg && cfg.env === 'prod' ? 'prod' : 'uat';
  const keys = !!(KEY && SECRET);
  const action = String(body.action || 'config');

  if (action === 'config') {
    return out({ ready: keys && !!(cfg && cfg.enabled), keys, enabled: !!(cfg && cfg.enabled), env, loginUrl: keys ? HOSTS[env].login + b64(KEY) : null });
  }

  if (action === 'link' || action === 'unlink') {
    const u = await member(req);
    if (!u) return out({ ok: false, error: 'Sign in first.' }, 401);
    if (action === 'unlink') {
      const { data: l } = await sb.from('dk_dupr_links').select('dupr_id').eq('member_id', u.id).maybeSingle();
      if (l && keys) { try { await partner(env, PATHS.unsubscribe, 'POST', { duprIds: [l.dupr_id], topic: 'RATING' }); } catch { /* ignore */ } }
      await sb.from('dk_dupr_links').delete().eq('member_id', u.id);
      await sb.from('dk_members').update({ dupr_id: null, dupr_doubles: null, dupr_singles: null, dupr_synced_at: null, dupr_linked_at: null }).eq('id', u.id);
      return out({ ok: true });
    }
    if (!keys || !cfg || !cfg.enabled) return out({ ok: false, error: 'DUPR connection is not open yet.' }, 409);
    const userToken = String(body.userToken || ''), refreshToken = String(body.refreshToken || '');
    if (userToken.length < 20) return out({ ok: false, error: 'DUPR login did not finish.' }, 400);
    const { data: mem } = await sb.from('dk_members').select('id').eq('id', u.id).maybeSingle();
    if (!mem) return out({ ok: false, error: 'Create your DinkyKong profile first.' }, 409);
    // never trust the browser: ask DUPR who this token belongs to
    const info = await userApi(env, PATHS.basicInfo, userToken);
    const duprId = String((info.j && (info.j.duprId || info.j.dupr_id)) || '').toUpperCase();
    if (!info.ok || !/^[0-9A-Z]{4,12}$/.test(duprId)) return out({ ok: false, error: 'DUPR could not confirm your account.' }, 400);
    const { data: other } = await sb.from('dk_dupr_links').select('member_id').eq('dupr_id', duprId).maybeSingle();
    if (other && other.member_id !== u.id) return out({ ok: false, error: 'This DUPR account is already connected to another DinkyKong member.' }, 409);
    let ent: any = null;
    try { const e = await userApi(env, PATHS.entitlements, userToken); if (e.ok) ent = e.j; } catch { /* ignore */ }
    const dbl = pickRating(info.j, 'double'), sgl = pickRating(info.j, 'single');
    await sb.from('dk_dupr_links').upsert({ member_id: u.id, dupr_id: duprId, dupr_user_id: String(info.j.id || ''), user_token: userToken, refresh_token: refreshToken || null,
      token_expires: new Date(Date.now() + (env === 'prod' ? 30 : 7) * 864e5).toISOString(), entitlements: ent, entitlements_at: ent ? new Date().toISOString() : null,
      basic_ok: ent ? hasBasic(ent) : true, linked_at: new Date().toISOString() });
    await sb.from('dk_members').update({ dupr_id: duprId, dupr_doubles: dbl, dupr_singles: sgl, dupr_synced_at: new Date().toISOString(), dupr_linked_at: new Date().toISOString() }).eq('id', u.id);
    let subscribed = false;
    try { const s = await partner(env, PATHS.subscribe, 'POST', { duprIds: [duprId], topic: 'RATING' }); subscribed = s.ok; } catch { /* ignore */ }
    if (subscribed) await sb.from('dk_dupr_links').update({ subscribed: true }).eq('member_id', u.id);
    return out({ ok: true, duprId, doubles: dbl, singles: sgl, basic: ent ? hasBasic(ent) : true });
  }

  if (action === 'flush' || action === 'register-webhook') {
    let allowed = !!(cfg && body.key && body.key === cfg.cron_key);
    if (!allowed) { const u = await member(req); allowed = !!(u && await isAdmin(u.id)); }
    if (!allowed) return out({ ok: false, error: 'Not allowed.' }, 403);
    if (!keys) return out({ ok: false, error: 'DUPR keys are not saved yet.' }, 409);

    if (action === 'register-webhook') {
      try { await partnerToken(env); } catch (e) { return out({ ok: false, error: String((e as Error).message) }, 502); }
      const url = Deno.env.get('SUPABASE_URL') + '/functions/v1/dupr-webhook?k=' + cfg.cron_key;
      const r = await partner(env, PATHS.webhookRegister, 'POST', { webhookUrl: url, topics: ['RATING'] });
      if (!r.ok) return out({ ok: false, error: 'DUPR did not register the webhook (' + r.status + ').' }, 502);
      await sb.from('dk_dupr_settings').update({ webhook_registered_at: new Date().toISOString() }).eq('id', 1);
      const { data: ls } = await sb.from('dk_dupr_links').select('dupr_id');
      const ids = (ls || []).map((l: any) => l.dupr_id);
      for (let i = 0; i < ids.length; i += 100) { try { await partner(env, PATHS.subscribe, 'POST', { duprIds: ids.slice(i, i + 100), topic: 'RATING' }); } catch { /* ignore */ } }
      if (ids.length) await sb.from('dk_dupr_links').update({ subscribed: true }).in('dupr_id', ids);
      return out({ ok: true, subscribed: ids.length });
    }

    if (!cfg.enabled) return out({ ok: true, off: true });
    try { await partnerToken(env); } catch (e) { return out({ ok: false, error: String((e as Error).message) }, 502); }
    let sent = 0, failed = 0, deleted = 0;
    const { data: dels } = await sb.from('dk_dupr_matches').select('id,match_code').eq('status', 'delete').limit(50);
    for (const d of dels || []) {
      const r = await partner(env, PATHS.matchDelete, 'DELETE', { matchCode: d.match_code });
      if (r.ok || r.status === 404) { await sb.from('dk_dupr_matches').update({ status: 'deleted' }).eq('id', d.id); deleted++; }
    }
    const { data: rows } = await sb.from('dk_dupr_matches').select('id,payload,attempts').eq('status', 'queued').lte('ready_at', new Date().toISOString()).order('id').limit(50);
    for (const m of rows || []) {
      const r = await partner(env, PATHS.matchCreate, 'POST', m.payload);
      const res = unwrap(r.j) || {};
      const code = res.matchCode || res.match_code || (res.result && res.result.matchCode);
      const dupErr = JSON.stringify(r.j || '').toLowerCase().includes('already exists');
      if ((r.ok && code) || dupErr) {
        await sb.from('dk_dupr_matches').update({ status: 'sent', match_code: code || null, sent_at: new Date().toISOString(), reason: dupErr ? 'Already on DUPR' : null }).eq('id', m.id); sent++;
      } else {
        const tries = (m.attempts || 0) + 1, msg = String((r.j && (r.j.message || r.j.error)) || ('HTTP ' + r.status)).slice(0, 200);
        await sb.from('dk_dupr_matches').update({ attempts: tries, reason: msg, status: tries >= 5 || (r.status >= 400 && r.status < 500 && r.status !== 429) ? 'failed' : 'queued',
          ready_at: new Date(Date.now() + 30 * 60e3).toISOString() }).eq('id', m.id); failed++;
      }
    }
    return out({ ok: true, sent, failed, deleted });
  }
  return out({ ok: false, error: 'Unknown action.' }, 400);
});
