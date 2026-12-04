// lib/google-ads.js — read-only Google Ads API reporting (2026-12-01).
// Uses the OAuth login saved by google-ads-oauth.js (app_config 'google_ads_oauth')
// and the developer token (Netlify GOOGLE_ADS_DEV_TOKEN). Explorer access is enough:
// one run = 2 search calls. Writes pipeline_state 'google_ads_cost' for S.U.N.
const SUPA_URL = process.env.SUPABASE_URL || 'https://kbtobyoumvbcxfbugsid.supabase.co';
const SUPA_KEY = process.env.SUPA_SERVICE_KEY;
const DEV_TOKEN = process.env.GOOGLE_ADS_DEV_TOKEN || '';
const MCC = '7738871868';
const SINCE = '2026-04-01';
const VERSIONS = ['v25', 'v24', 'v23'];

const sh = () => ({ apikey: SUPA_KEY, Authorization: 'Bearer ' + SUPA_KEY, 'Content-Type': 'application/json' });
const day = d => d.toISOString().slice(0, 10);

async function readCfg() {
  const r = await fetch(SUPA_URL + '/rest/v1/app_config?key=eq.google_ads_oauth&select=value', { headers: sh() });
  if (!r.ok) throw new Error('app_config read HTTP ' + r.status);
  const rows = await r.json();
  return (rows[0] && rows[0].value) || null;
}
async function writeState(key, value) {
  await fetch(SUPA_URL + '/rest/v1/pipeline_state?on_conflict=key', {
    method: 'POST',
    headers: Object.assign(sh(), { Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify({ key, value: JSON.stringify(value), updated_at: new Date().toISOString() })
  });
}
async function accessToken(cfg) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: cfg.client_id, client_secret: cfg.client_secret, refresh_token: cfg.refresh_token, grant_type: 'refresh_token' }).toString()
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw Object.assign(new Error('login refused: ' + (j.error_description || j.error || r.status)), { reason: 'auth' });
  return j.access_token;
}
// GAQL search, all pages. Returns rows array.
async function search(ver, token, customerId, query) {
  const out = [];
  let pageToken;
  for (let i = 0; i < 20; i++) {
    const r = await fetch('https://googleads.googleapis.com/' + ver + '/customers/' + customerId + '/googleAds:search', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'developer-token': DEV_TOKEN, 'login-customer-id': MCC, 'Content-Type': 'application/json' },
      body: JSON.stringify(pageToken ? { query, pageToken } : { query })
    });
    const txt = await r.text();
    if (!r.ok) {
      // Pull Google's real error codes out of the body (the first 300 chars cut them off).
      let why = '';
      try {
        const e = JSON.parse(txt).error || {};
        (e.details || []).forEach(d => (d.errors || []).forEach(x => {
          why += ' [' + JSON.stringify(x.errorCode || {}) + ' ' + (x.message || '') + ']';
        }));
        if (!why) why = ' ' + (e.message || '');
      } catch (_) { why = ' ' + txt.slice(0, 300); }
      throw Object.assign(new Error('HTTP ' + r.status + ':' + why), { status: r.status, body: txt });
    }
    const j = JSON.parse(txt || '{}');
    (j.results || []).forEach(x => out.push(x));
    if (!j.nextPageToken) break;
    pageToken = j.nextPageToken;
  }
  return out;
}

async function run() {
  const at = new Date().toISOString();
  const res = { at, ok: false, source: 'ads_api', rows: [], accounts: [], reason: null, detail: null };
  try {
    if (!SUPA_KEY) throw Object.assign(new Error('SUPA_SERVICE_KEY missing'), { reason: 'config' });
    if (!DEV_TOKEN) throw Object.assign(new Error('GOOGLE_ADS_DEV_TOKEN missing'), { reason: 'config' });
    const cfg = await readCfg();
    if (!cfg || !cfg.refresh_token) throw Object.assign(new Error('Google Ads not connected'), { reason: 'not_connected' });
    const token = await accessToken(cfg);

    // Pick an API version that answers.
    let ver = null, clients = null, lastErr = null;
    for (const v of VERSIONS) {
      try {
        clients = await search(v, token, MCC,
          "SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager, customer_client.status FROM customer_client WHERE customer_client.level <= 1");
        ver = v; break;
      } catch (e) {
        lastErr = e;
        if (e.status === 404 || /UNSUPPORTED_VERSION/.test(e.body || '')) continue;
        throw e;
      }
    }
    if (!ver) throw lastErr || new Error('no API version answered');
    res.version = ver;
    const accts = clients.map(c => c.customerClient).filter(c => c && !c.manager && c.status !== 'CANCELED' && c.status !== 'CLOSED');
    res.accounts = accts.map(c => ({ id: String(c.id), name: c.descriptiveName || '' }));
    if (!accts.length) throw Object.assign(new Error('no ad account under the manager account'), { reason: 'no_account' });

    const today = day(new Date()), d30 = day(new Date(Date.now() - 30 * 86400000));
    const by = {};
    for (const a of accts) {
      const q = (from) => "SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions FROM campaign WHERE segments.date BETWEEN '" + from + "' AND '" + today + "'";
      const all = await search(ver, token, String(a.id), q(SINCE));
      const last = await search(ver, token, String(a.id), q(d30));
      const add = (rows, f) => rows.forEach(x => {
        const id = String(x.campaign.id);
        const o = by[id] = by[id] || { id, name: x.campaign.name, status: x.campaign.status, type: x.campaign.advertisingChannelType, account: String(a.id), cost: 0, clicks: 0, impr: 0, conv: 0, cost30: 0, clicks30: 0, conv30: 0 };
        const m = x.metrics || {};
        const cost = (Number(m.costMicros) || 0) / 1e6, clicks = Number(m.clicks) || 0, conv = Number(m.conversions) || 0;
        if (f === 'all') { o.cost += cost; o.clicks += clicks; o.impr += Number(m.impressions) || 0; o.conv += conv; }
        else { o.cost30 += cost; o.clicks30 += clicks; o.conv30 += conv; }
      });
      add(all, 'all'); add(last, 'd30');
    }
    res.rows = Object.values(by).filter(o => o.cost > 0 || o.clicks > 0 || o.status === 'ENABLED').sort((a, b) => b.cost - a.cost);
    res.ok = true;
    if (!res.rows.length) res.reason = 'no_rows';
  } catch (e) {
    res.reason = e.reason || (e.status ? 'http_' + e.status : 'error');
    res.detail = String(e.message || e).slice(0, 400);
  }
  try { await writeState('google_ads_cost', res); } catch (e) { console.warn('google-ads: state write failed', e.message); }
  return res;
}

// ── Job relay (2026-12-01) ─────────────────────────────────────────────
// app_config 'google_ads_jobs' = { jobs: [ { id, type:'query'|'mutate', customer_id,
//   query | operations, validate_only, approved, status } ] }   (service-role only)
// Queries run whenever pending. Mutates run ONLY when approved === true (set after
// Dennis says yes in chat); validate_only mutates may run without approval since
// Google checks them without changing anything. Results land in each job.
async function readKey(key) {
  const r = await fetch(SUPA_URL + '/rest/v1/app_config?key=eq.' + key + '&select=value', { headers: sh() });
  if (!r.ok) throw new Error('app_config read HTTP ' + r.status);
  const rows = await r.json();
  return (rows[0] && rows[0].value) || null;
}
async function writeKey(key, value) {
  const r = await fetch(SUPA_URL + '/rest/v1/app_config?on_conflict=key', {
    method: 'POST',
    headers: Object.assign(sh(), { Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify([{ key, value, updated_at: new Date().toISOString() }])
  });
  if (!r.ok) throw new Error('app_config write HTTP ' + r.status);
}
async function pickVersion(token) {
  for (const v of VERSIONS) {
    try { await search(v, token, MCC, 'SELECT customer.id FROM customer LIMIT 1'); return v; }
    catch (e) { if (e.status === 404 || /UNSUPPORTED_VERSION/.test(e.body || '')) continue; throw e; }
  }
  throw new Error('no API version answered');
}
// imageAsset: { fetchUrl: 'https://fixmy.energy/...' } → fetched here and sent as base64 data,
// so an image upload job doesn't need megabytes pasted into app_config. fixmy.energy images only.
async function inlineImages(node) {
  if (Array.isArray(node)) { for (const x of node) await inlineImages(x); return; }
  if (!node || typeof node !== 'object') return;
  if (node.imageAsset && node.imageAsset.fetchUrl) {
    const u = new URL(node.imageAsset.fetchUrl);
    if (u.protocol !== 'https:' || !/^(www\.)?fixmy\.energy$/.test(u.hostname)) throw new Error('image fetch: only https://fixmy.energy allowed');
    const r = await fetch(u.toString());
    const ct = r.headers.get('content-type') || '';
    if (!r.ok || !/^image\/(jpeg|png|gif)/.test(ct)) throw new Error('image fetch failed: HTTP ' + r.status + ' ' + ct + ' ' + u.pathname);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 5 * 1024 * 1024) throw new Error('image too large: ' + u.pathname);
    node.imageAsset = { data: buf.toString('base64') };
  }
  for (const k of Object.keys(node)) await inlineImages(node[k]);
}
async function mutate(ver, token, customerId, operations, validateOnly, partialFailure) {
  const r = await fetch('https://googleads.googleapis.com/' + ver + '/customers/' + customerId + '/googleAds:mutate', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'developer-token': DEV_TOKEN, 'login-customer-id': MCC, 'Content-Type': 'application/json' },
    body: JSON.stringify({ mutateOperations: operations, validateOnly: !!validateOnly, partialFailure: !!partialFailure })
  });
  const txt = await r.text();
  let j; try { j = JSON.parse(txt || '{}'); } catch (e) { j = { raw: txt.slice(0, 2000) }; }
  return { ok: r.ok, status: r.status, body: j };
}
async function runJobs() {
  const doc = await readKey('google_ads_jobs');
  const jobs = (doc && doc.jobs) || [];
  const todo = jobs.filter(j => j && typeof j === 'object' && (!j.status || j.status === 'pending'));
  if (!todo.length) return { ran: 0 };
  let token, ver;
  try {
    const cfg = await readCfg();
    token = await accessToken(cfg);
    ver = await pickVersion(token);
  } catch (e) {
    // Record why nothing ran, so a stuck queue is visible (not silent).
    doc.last_error = { at: new Date().toISOString(), error: String(e.message || e).slice(0, 2000) };
    await writeKey('google_ads_jobs', Object.assign({}, doc, { jobs }));
    throw e;
  }
  // Claim the jobs before running them, so the 5-minute runner and a manual
  // run at the same moment can't both send the same change to Google.
  const claimAt = new Date().toISOString();
  todo.forEach(j => { j.status = 'running'; j.claimed_at = claimAt; });
  await writeKey('google_ads_jobs', Object.assign({}, doc, { jobs }));
  const fresh = await readKey('google_ads_jobs');
  const mine = new Set(((fresh && fresh.jobs) || []).filter(x => x && x.status === 'running' && x.claimed_at === claimAt).map(x => x.id));
  let ran = 0;
  for (const j of todo) {
    if (!mine.has(j.id)) continue;
    j.ran_at = new Date().toISOString(); j.version = ver;
    try {
      if (j.type === 'query') {
        const rows = await search(ver, token, String(j.customer_id || MCC), j.query);
        j.result = rows.slice(0, j.max_rows || 500); j.row_count = rows.length; j.status = 'done';
      } else if (j.type === 'mutate') {
        if (!j.validate_only && j.approved !== true) { j.status = 'waiting_approval'; continue; }
        const ops = JSON.parse(JSON.stringify(j.operations || [])); await inlineImages(ops);
        const m = await mutate(ver, token, String(j.customer_id), ops, j.validate_only, j.partial_failure);
        j.result = m.body; j.http = m.status; j.status = m.ok ? 'done' : 'failed';
      } else { j.status = 'failed'; j.error = 'unknown type'; }
    } catch (e) {
      j.status = 'failed'; j.error = String(e.message || e).slice(0, 4000);
    }
    ran++;
  }
  // Write back only our own jobs onto the latest copy (keeps anything queued meanwhile).
  const latest = await readKey('google_ads_jobs');
  const byId = new Map(todo.filter(j => mine.has(j.id)).map(j => [j.id, j]));
  const merged = ((latest && latest.jobs) || jobs).map(x => (x && byId.has(x.id) && x.claimed_at === claimAt) ? byId.get(x.id) : x);
  await writeKey('google_ads_jobs', Object.assign({}, latest || doc, { jobs: merged, last_run: new Date().toISOString() }));
  return { ran };
}
module.exports = { run, runJobs, readCfg, accessToken, pickVersion, readKey, writeKey, search, MCC, DEV_TOKEN };
