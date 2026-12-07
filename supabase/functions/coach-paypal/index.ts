// coach-paypal: applies a Coach Booking plan (₱88 / month) paid with PayPal.
// The browser sends { payment, capture } after PayPal took the money. We never trust that:
// we ask the Pixel8 site (the only server holding the PayPal secret) what PayPal says about the capture,
// and apply the payment only if it is COMPLETED, in PHP, for exactly the reserved amount, and tagged DK-<payment>.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const ORIGINS = ['https://dinkykong.pro', 'https://www.dinkykong.pro', 'https://kuramapbscorer.vercel.app'];
const VERIFY = 'https://pixel8-photobooth.vercel.app/api/paypal-verify?capture=';

function headers(req: Request) {
  const o = req.headers.get('origin') || '';
  return {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    Vary: 'Origin'
  };
}

Deno.serve(async (req) => {
  const h = headers(req);
  const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: h });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  if (req.method !== 'POST') return out({ ok: false, error: 'Use POST.' }, 405);
  let body: { payment?: number; capture?: string } = {};
  try { body = await req.json(); } catch { return out({ ok: false, error: 'Bad request.' }, 400); }
  const payment = Number(body.payment), capture = String(body.capture || '').trim().toUpperCase();
  if (!Number.isInteger(payment) || payment < 1 || !/^[A-Z0-9]{10,30}$/.test(capture)) return out({ ok: false, error: 'Missing payment.' }, 400);

  let pp: { ok?: boolean; status?: string; currency?: string; amount?: number; device?: string; mode?: string } = {};
  try {
    const r = await fetch(VERIFY + encodeURIComponent(capture));
    pp = await r.json();
  } catch { return out({ ok: false, error: 'Could not reach PayPal. Try again in a minute.' }, 502); }
  if (!pp.ok) return out({ ok: false, error: 'PayPal does not know this payment.' }, 404);
  if (pp.mode !== 'live') return out({ ok: false, error: 'PayPal is in test mode.' }, 409);
  if (pp.status !== 'COMPLETED' || pp.currency !== 'PHP') return out({ ok: false, error: 'The PayPal payment is not completed yet.', status: pp.status }, 402);
  if (String(pp.device || '').toUpperCase() !== 'DK-' + payment) return out({ ok: false, error: 'This PayPal payment is for something else.' }, 409);

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data, error } = await sb.rpc('dk_coach_paypal_confirm', { p_id: payment, p_capture: capture, p_amount: pp.amount });
  if (error) {
    const m = error.message || '';
    return out({ ok: false, error: m.includes('WRONG_AMOUNT') ? 'The amount paid does not match the plan.' : m.includes('NOT_CHECKOUT') ? 'This payment was already handled.' : 'Could not apply the payment.' }, 409);
  }
  return out({ ok: true, ...(data as object) });
});
