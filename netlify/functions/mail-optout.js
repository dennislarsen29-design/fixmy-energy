// Public do-not-mail opt-out (fixmy.energy/nomail). The person types the 6-character code printed on their postcard;
// that home is added to the do-not-mail list (customers.mail_optout + mail_optouts by address) and any unsent cards
// to it are canceled. Mail only: it does not set the phone/text DNC flag.
const M = require('./lib/mail');
const OK = ['https://fixmy.energy', 'https://www.fixmy.energy'];
exports.handler = async function (event) {
  const origin = (event.headers || {}).origin || '';
  const cors = { 'Access-Control-Allow-Origin': OK.indexOf(origin) > -1 ? origin : OK[0], 'Access-Control-Allow-Headers': 'Content-Type', 'Content-Type': 'application/json' };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  const J = (c, o) => ({ statusCode: c, headers: cors, body: JSON.stringify(o) });
  if (event.httpMethod !== 'POST') return J(405, { error: 'post_only' });
  let b = {}; try { b = JSON.parse(event.body || '{}'); } catch (e) { return J(400, { error: 'bad_json' }); }
  const code = String(b.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^[A-Z0-9]{6}$/.test(code)) return J(400, { error: 'bad_code', message: 'The code is the 6 letters and numbers printed on your card.' });
  // Anti-guessing: max 10 wrong codes per connection per hour (IP from Netlify's own header, not spoofable x-forwarded-for).
  const ip = String((event.headers || {})['x-nf-client-connection-ip'] || 'unknown').slice(0, 64);
  const logTry = ok => M.rest('mail_optout_attempts', { method: 'POST', headers: M.sh({ Prefer: 'return=minimal' }), body: JSON.stringify({ ip, ok }) }).catch(() => {});
  try {
    const since = new Date(Date.now() - 3600e3).toISOString();
    const bad = await M.rest('mail_optout_attempts?select=id&ok=eq.false&ip=eq.' + encodeURIComponent(ip) + '&created_at=gte.' + since + '&limit=11');
    if (bad.length >= 10) return J(429, { error: 'too_many', message: 'Too many tries. Please wait an hour, or call (619) 777-6527 and we\'ll remove you.' });
  } catch (e) {}
  try {
    const piece = (await M.rest('mail_pieces?code=eq.' + code + '&select=id,customer_id,to_address&limit=1'))[0];
    if (!piece) { await logTry(false); return J(404, { error: 'not_found', message: 'We couldn\'t find that code. Check the card and try again.' }); }
    const now = new Date().toISOString();
    const key = M.addrKey(piece.to_address || {});
    await M.rest('mail_optouts?on_conflict=addr_key', { method: 'POST', headers: M.sh({ Prefer: 'resolution=ignore-duplicates,return=minimal' }), body: JSON.stringify([{ addr_key: key, customer_id: piece.customer_id, code }]) });
    if (piece.customer_id) {
      await M.rest('customers?id=eq.' + piece.customer_id, { method: 'PATCH', headers: M.sh({ Prefer: 'return=minimal' }), body: JSON.stringify({ mail_optout: true, mail_optout_at: now }) });
      await M.rest('mail_pieces?customer_id=eq.' + piece.customer_id + '&status=eq.pending', { method: 'PATCH', headers: M.sh({ Prefer: 'return=minimal' }), body: JSON.stringify({ status: 'canceled', error: 'opted out of mail' }) });
    }
    await logTry(true);
    return J(200, { ok: true });
  } catch (e) { return J(500, { error: 'server', message: 'Something went wrong. Please try again, or call (619) 777-6527.' }); }
};
