// lib/meta-jobs.js — Meta (Facebook/Instagram) Marketing API job relay (2026-12-01), same pattern as google-ads.js runJobs.
// Claude queues jobs in Supabase app_config key 'meta_ads_jobs' = { jobs: [...] }:
//   { id, type:'get',  path:'act_<id>/campaigns?fields=...' }                 -> read (META_ADS_TOKEN, ads_read)
//   { id, type:'post', path:'<object id>', params:{...}, approved:true }       -> change (META_ADS_EDIT_TOKEN, ads_management)
// A 'post' runs only with approved:true (set only after Dennis says yes in chat). Results are written back on each job.
// Jobs are claimed before running so a manual run and the 5-minute tick can't both send the same change.
const SUPA_URL = process.env.SUPABASE_URL || 'https://kbtobyoumvbcxfbugsid.supabase.co';
const SUPA_KEY = process.env.SUPA_SERVICE_KEY;
const G = 'https://graph.facebook.com/v21.0/';
const KEY = 'meta_ads_jobs';
const sh = () => ({ apikey: SUPA_KEY, Authorization: 'Bearer ' + SUPA_KEY, 'Content-Type': 'application/json' });

async function readKey() {
  const r = await fetch(SUPA_URL + '/rest/v1/app_config?key=eq.' + KEY + '&select=value', { headers: sh() });
  if (!r.ok) throw new Error('app_config read HTTP ' + r.status);
  const rows = await r.json();
  return (rows[0] && rows[0].value) || null;
}
async function writeKey(value) {
  const r = await fetch(SUPA_URL + '/rest/v1/app_config?on_conflict=key', {
    method: 'POST', headers: Object.assign(sh(), { Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify([{ key: KEY, value, updated_at: new Date().toISOString() }])
  });
  if (!r.ok) throw new Error('app_config write HTTP ' + r.status);
}
// Reads follow paging up to max_pages; never logs or returns the token.
async function graphGet(path, token, maxPages) {
  let url = G + path + (path.indexOf('?') > -1 ? '&' : '?') + 'access_token=' + encodeURIComponent(token);
  const out = []; let pages = 0, single = null;
  while (url && pages < (maxPages || 5)) {
    const r = await fetch(url); const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error('HTTP ' + r.status + ': ' + JSON.stringify(j.error || j).slice(0, 1500));
    if (Array.isArray(j.data)) { j.data.forEach(x => out.push(x)); url = j.paging && j.paging.next; }
    else { single = j; url = null; }
    pages++;
  }
  return single || out;
}
async function graphPost(path, token, params) {
  const body = new URLSearchParams();
  Object.keys(params || {}).forEach(k => { const v = params[k]; body.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v)); });
  body.append('access_token', token);
  const r = await fetch(G + path, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok && !j.error, status: r.status, body: j };
}

async function runJobs() {
  if (!SUPA_KEY) throw new Error('SUPA_SERVICE_KEY missing');
  const doc = await readKey();
  const jobs = (doc && doc.jobs) || [];
  const todo = jobs.filter(j => j && typeof j === 'object' && (!j.status || j.status === 'pending'));
  if (!todo.length) return { ran: 0 };
  const readTok = process.env.META_ADS_TOKEN || '', editTok = process.env.META_ADS_EDIT_TOKEN || '';
  const claimAt = new Date().toISOString();
  todo.forEach(j => { j.status = 'running'; j.claimed_at = claimAt; });
  await writeKey(Object.assign({}, doc, { jobs }));
  const fresh = await readKey();
  const mine = new Set(((fresh && fresh.jobs) || []).filter(x => x && x.status === 'running' && x.claimed_at === claimAt).map(x => x.id));
  let ran = 0;
  for (const j of todo) {
    if (!mine.has(j.id)) continue;
    j.ran_at = new Date().toISOString();
    try {
      if (j.type === 'get') {
        if (!readTok) throw new Error('META_ADS_TOKEN is not set in Netlify');
        const res = await graphGet(String(j.path || ''), readTok, j.max_pages);
        j.result = Array.isArray(res) ? res.slice(0, j.max_rows || 500) : res;
        j.row_count = Array.isArray(res) ? res.length : 1; j.status = 'done';
      } else if (j.type === 'post') {
        if (j.approved !== true) { j.status = 'waiting_approval'; continue; }
        if (!editTok) throw new Error('META_ADS_EDIT_TOKEN is not set in Netlify');
        const m = await graphPost(String(j.path || ''), editTok, j.params || {});
        j.result = m.body; j.http = m.status; j.status = m.ok ? 'done' : 'failed';
      } else { j.status = 'failed'; j.error = 'unknown type'; }
    } catch (e) { j.status = 'failed'; j.error = String(e.message || e).slice(0, 4000); }
    ran++;
  }
  const latest = await readKey();
  const byId = new Map(todo.filter(j => mine.has(j.id)).map(j => [j.id, j]));
  const merged = ((latest && latest.jobs) || jobs).map(x => (x && byId.has(x.id) && x.claimed_at === claimAt) ? byId.get(x.id) : x);
  await writeKey(Object.assign({}, latest || doc, { jobs: merged, last_run: new Date().toISOString(), tokens: { read: !!readTok, edit: !!editTok } }));
  return { ran };
}
module.exports = { runJobs };
