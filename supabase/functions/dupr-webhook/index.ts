// dupr-webhook: DUPR posts RATING / RATING_SEED events here (registered by the `dupr` function with ?k=<secret>).
// Keeps each connected member's official DUPR ratings current. Always answers 200 quickly, as DUPR requires.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const ok = () => new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } });

function pick(o: any, kind: 'double' | 'single'): number | null {
  if (!o || typeof o !== 'object') return null;
  for (const [k, v] of Object.entries(o)) {
    const lk = k.toLowerCase();
    if (lk.includes(kind) && !lk.includes('verified') && !lk.includes('provisional')) {
      const n = typeof v === 'object' && v ? Number((v as any).rating ?? (v as any).value) : Number(v);
      if (Number.isFinite(n) && n > 1 && n < 9) return Math.round(n * 1000) / 1000;
    }
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return ok();
  const k = new URL(req.url).searchParams.get('k') || '';
  const { data: cfg } = await sb.from('dk_dupr_settings').select('cron_key').eq('id', 1).single();
  if (!cfg || k !== cfg.cron_key) return new Response('{"ok":false}', { status: 403 });
  let b: any = {};
  try { b = await req.json(); } catch { return ok(); }
  const ev = String(b.event || ''), m = b.message || {};
  if (!['RATING', 'RATING_SEED'].includes(ev)) return ok();
  const duprId = String(m.duprId || '').toUpperCase();
  if (!duprId) return ok();
  const r = m.rating || {};
  const upd: Record<string, unknown> = { dupr_synced_at: new Date().toISOString() };
  const d = pick(r, 'double'), s = pick(r, 'single');
  if (d != null) upd.dupr_doubles = d;
  if (s != null) upd.dupr_singles = s;
  await sb.from('dk_members').update(upd).eq('dupr_id', duprId);
  return ok();
});
