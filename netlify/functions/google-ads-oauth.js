// google-ads-oauth.js — one-time "Connect Google Ads" sign-in (2026-12-01)
//
// Setup (once): the OAuth Client ID + secret from Google Cloud project
// "Solar Review Ads" are stored by Dennis in Supabase app_config
//   key 'google_ads_oauth' → { client_id, client_secret }
// (pasted in his own Supabase SQL editor — never in chat or code).
//
// Flow:
//   GET  ?start=1        → redirects to Google's consent screen
//   GET  ?code&state     → Google sends the user back here; we swap the code
//                          for a refresh token and save it into the same
//                          app_config row, then test it with the Ads API.
//   GET  ?status=1       → JSON: is it connected (never returns secrets)
//
// Safety: the OAuth app is "Internal" (only fixmy.energy accounts can sign in),
// state is an HMAC (CSRF), and only info@fixmy.energy may connect.

const crypto = require('crypto');

const SUPA_URL = process.env.SUPABASE_URL || 'https://kbtobyoumvbcxfbugsid.supabase.co';
const SUPA_KEY = process.env.SUPA_SERVICE_KEY;
const DEV_TOKEN = process.env.GOOGLE_ADS_DEV_TOKEN || '';
const REDIRECT = 'https://fixmy.energy/.netlify/functions/google-ads-oauth';
const ALLOWED_EMAIL = 'info@fixmy.energy';
const CFG_KEY = 'google_ads_oauth';
const API_VERSIONS = ['v25', 'v24', 'v23', 'v22', 'v21'];

function sh() {
  return { apikey: SUPA_KEY, Authorization: 'Bearer ' + SUPA_KEY, 'Content-Type': 'application/json' };
}
async function readCfg() {
  const r = await fetch(SUPA_URL + '/rest/v1/app_config?key=eq.' + CFG_KEY + '&select=value', { headers: sh() });
  if (!r.ok) throw new Error('app_config read failed: HTTP ' + r.status);
  const rows = await r.json();
  return (rows[0] && rows[0].value) || null;
}
async function writeCfg(value) {
  const r = await fetch(SUPA_URL + '/rest/v1/app_config?on_conflict=key', {
    method: 'POST',
    headers: Object.assign(sh(), { Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify([{ key: CFG_KEY, value, updated_at: new Date().toISOString() }])
  });
  if (!r.ok) throw new Error('app_config write failed: HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200));
}

function sign(secret, payload) {
  return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
}
function makeState(secret) {
  const t = String(Date.now());
  return t + '.' + sign(secret, 'gads|' + t);
}
function checkState(secret, state) {
  const [t, sig] = String(state || '').split('.');
  if (!t || !sig) return false;
  if (Date.now() - Number(t) > 15 * 60 * 1000) return false;
  const want = sign(secret, 'gads|' + t);
  return want.length === sig.length && crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig));
}

function page(title, body, ok) {
  const color = ok ? '#2f7d1e' : '#C62828';
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    body: '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + title + '</title><body style="font:17px/1.5 system-ui,sans-serif;max-width:560px;margin:48px auto;padding:0 16px;color:#1b1b1b">' +
      '<h1 style="color:' + color + ';font-size:24px">' + title + '</h1>' + body + '</body>'
  };
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function testAds(accessToken) {
  if (!DEV_TOKEN) return { ok: false, detail: 'GOOGLE_ADS_DEV_TOKEN is not set in Netlify.' };
  for (const v of API_VERSIONS) {
    const r = await fetch('https://googleads.googleapis.com/' + v + '/customers:listAccessibleCustomers', {
      headers: { Authorization: 'Bearer ' + accessToken, 'developer-token': DEV_TOKEN }
    });
    if (r.status === 404) continue;
    const txt = await r.text();
    if (/UNSUPPORTED_VERSION/.test(txt)) continue;
    if (r.ok) {
      let ids = [];
      try { ids = (JSON.parse(txt).resourceNames || []).map(n => n.replace('customers/', '')); } catch (e) {}
      return { ok: true, version: v, ids };
    }
    return { ok: false, version: v, detail: 'HTTP ' + r.status + ': ' + txt.slice(0, 400) };
  }
  return { ok: false, detail: 'No supported API version answered (tried ' + API_VERSIONS.join(', ') + ').' };
}

exports.handler = async (event) => {
  const q = event.queryStringParameters || {};
  if (!SUPA_KEY) return page('Not set up', '<p>SUPA_SERVICE_KEY is missing on the server.</p>', false);

  let cfg;
  try { cfg = await readCfg(); } catch (e) { return page('Could not read settings', '<p>' + esc(e.message) + '</p>', false); }
  const hasClient = !!(cfg && cfg.client_id && cfg.client_secret);

  if (q.status) {
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: JSON.stringify({
        has_client: hasClient,
        connected: !!(cfg && cfg.refresh_token),
        connected_email: (cfg && cfg.connected_email) || null,
        connected_at: (cfg && cfg.connected_at) || null,
        accessible_customers: (cfg && cfg.accessible_customers) || null,
        last_test: (cfg && cfg.last_test) || null,
        dev_token_set: !!DEV_TOKEN
      })
    };
  }

  if (!hasClient) {
    return page('Keys not saved yet',
      '<p>Save the Client ID and Client secret in Supabase first (SQL Editor, the one-time insert Claude gave you), then open this link again.</p>', false);
  }

  // ?test=1 — re-test with the saved login (no new sign-in needed)
  if (q.test) {
    if (!cfg.refresh_token) return page('Not connected yet', '<p><a href="?start=1">Connect Google Ads</a> first.</p>', false);
    const rr = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: cfg.client_id, client_secret: cfg.client_secret, refresh_token: cfg.refresh_token, grant_type: 'refresh_token' }).toString()
    });
    const rt = await rr.json().catch(() => ({}));
    if (!rr.ok || !rt.access_token) return page('Saved login was refused', '<p>' + esc(rt.error_description || rt.error || ('HTTP ' + rr.status)) + '. <a href="?start=1">Sign in again</a>.</p>', false);
    const test = await testAds(rt.access_token);
    const next = Object.assign({}, cfg, {
      accessible_customers: test.ok ? test.ids : (cfg.accessible_customers || null),
      last_test: { at: new Date().toISOString(), ok: test.ok, version: test.version || null, detail: test.detail || null }
    });
    try { await writeCfg(next); } catch (e) {}
    return test.ok
      ? page('Google Ads API works', '<p>✓ Answered on ' + esc(test.version) + '. Accounts it can see: <b>' + esc(test.ids.join(', ') || 'none') + '</b>.</p>', true)
      : page('API test not passing yet', '<p><i>' + esc(test.detail) + '</i></p><p>If this mentions the developer token or test accounts, that is expected until Google approves Basic access.</p>', false);
  }

  if (q.start) {
    const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
      client_id: cfg.client_id,
      redirect_uri: REDIRECT,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/adwords openid email',
      access_type: 'offline',
      prompt: 'consent',
      login_hint: ALLOWED_EMAIL,
      state: makeState(cfg.client_secret)
    }).toString();
    return { statusCode: 302, headers: { Location: url, 'Cache-Control': 'no-store' }, body: '' };
  }

  if (q.error) return page('Sign-in canceled', '<p>Google said: ' + esc(q.error) + '. Nothing was saved.</p>', false);

  if (q.code) {
    if (!checkState(cfg.client_secret, q.state)) {
      return page('Link expired', '<p>This sign-in link is old or invalid. <a href="?start=1">Start again</a>.</p>', false);
    }
    const tr = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: q.code, client_id: cfg.client_id, client_secret: cfg.client_secret,
        redirect_uri: REDIRECT, grant_type: 'authorization_code'
      }).toString()
    });
    const tok = await tr.json().catch(() => ({}));
    if (!tr.ok || !tok.access_token) {
      return page('Google refused the sign-in', '<p>' + esc(tok.error_description || tok.error || ('HTTP ' + tr.status)) + '</p>', false);
    }
    let email = '';
    try {
      const ur = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: 'Bearer ' + tok.access_token } });
      email = ((await ur.json()).email || '').toLowerCase();
    } catch (e) {}
    if (email !== ALLOWED_EMAIL) {
      return page('Wrong account', '<p>Signed in as <b>' + esc(email || 'unknown') + '</b>. Only ' + ALLOWED_EMAIL + ' can connect Google Ads. <a href="?start=1">Try again</a>.</p>', false);
    }
    if (!tok.refresh_token && !cfg.refresh_token) {
      return page('No long-term login returned', '<p>Google did not return a refresh token. <a href="?start=1">Try again</a>.</p>', false);
    }
    const test = await testAds(tok.access_token);
    const next = Object.assign({}, cfg, {
      refresh_token: tok.refresh_token || cfg.refresh_token,
      connected_email: email,
      connected_at: new Date().toISOString(),
      accessible_customers: test.ok ? test.ids : (cfg.accessible_customers || null),
      last_test: { at: new Date().toISOString(), ok: test.ok, version: test.version || null, detail: test.detail || null }
    });
    try { await writeCfg(next); } catch (e) { return page('Could not save', '<p>' + esc(e.message) + '</p>', false); }
    const testLine = test.ok
      ? '<p>✓ The Google Ads API answered (' + esc(test.version) + '). Accounts it can see: <b>' + esc(test.ids.join(', ') || 'none') + '</b>.</p>'
      : '<p>The login is saved, but the Ads API test did not pass yet: <i>' + esc(test.detail) + '</i>. This is expected until Google approves Basic access for the developer token.</p>';
    return page('Google Ads connected', '<p>Signed in as <b>' + esc(email) + '</b>. The login is saved privately. You can close this page.</p>' + testLine, true);
  }

  return page('Connect Google Ads', '<p><a href="?start=1" style="display:inline-block;background:#8DC63F;color:#14200a;padding:12px 20px;border-radius:10px;font-weight:600;text-decoration:none">Connect Google Ads</a></p>', true);
};
