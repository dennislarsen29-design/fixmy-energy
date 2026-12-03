// lib/customer-lists.js — keep two customer lists in sync on Google + Meta (2026-12-02, per Dennis).
//   paid  = everyone who has paid us or bought a job  → EXCLUDE from prospecting ads
//   upsell = diagnostic customers with no battery/system yet, not DNC/dead → battery win-back ads
// Only hashed email/phone are sent (SHA-256), never names. Runs only once Dennis approved:
// app_config 'ad_conversion_settings' { lists_upload:true, lists:{ google:{paid,upsell}, meta:{paid,upsell} } }
// (list ids come from approved list-creation jobs). Result in pipeline_state 'customer_lists_last'.
const crypto = require('crypto');
const ga = require('./google-ads');
const SUPA_URL = process.env.SUPABASE_URL || 'https://kbtobyoumvbcxfbugsid.supabase.co';
const SUPA_KEY = process.env.SUPA_SERVICE_KEY;
const ACCOUNT = '9678393097';
const sh = () => ({ apikey: SUPA_KEY, Authorization: 'Bearer ' + SUPA_KEY, 'Content-Type': 'application/json' });
const hash = v => crypto.createHash('sha256').update(String(v).trim().toLowerCase()).digest('hex');
function e164(raw) { let d = String(raw || '').replace(/\D/g, ''); if (d.length === 11 && d[0] === '1') d = d.slice(1); return d.length === 10 ? '+1' + d : null; }
function goodEmail(e) { return e && /@/.test(e) && !/@pending\.fixmy\.energy$/i.test(e) ? String(e).trim().toLowerCase() : null; }

async function rest(path) {
  const r = await fetch(SUPA_URL + '/rest/v1/' + path, { headers: sh() });
  if (!r.ok) throw new Error(path.split('?')[0] + ' HTTP ' + r.status);
  return r.json();
}
async function build() {
  // Ask only for the rows that matter: the database returns at most 1,000 per request and
  // the customers table holds ~43k (mostly Black Box), so an unfiltered read misses most buyers.
  const SEL = 'id,email,phone,sold_type,dnc,disposition_exit';
  const paidIds = new Set();
  (await rest('payments?select=customer_id&category=eq.revenue&customer_id=not.is.null&order=id.asc&limit=1000')).forEach(p => paidIds.add(p.customer_id));
  const byId = {};
  (await rest('customers?select=' + SEL + '&sold_type=not.is.null&order=id.asc&limit=1000')).forEach(c => { byId[c.id] = c; });
  const need = [...paidIds].filter(id => !byId[id]);
  for (let i = 0; i < need.length; i += 150) {
    (await rest('customers?select=' + SEL + '&id=in.(' + need.slice(i, i + 150).join(',') + ')')).forEach(c => { byId[c.id] = c; });
  }
  const rows = Object.values(byId);
  const people = c => ({ email: goodEmail(c.email), phone: e164(c.phone) });
  const paid = [], upsell = [];
  rows.forEach(c => {
    const p = people(c);
    if (!p.email && !p.phone) return;
    if (c.sold_type || paidIds.has(c.id)) paid.push(p);
    if (c.sold_type === 'diagnostic' && !c.dnc && c.disposition_exit !== 'dead') upsell.push(p);
  });
  return { paid, upsell };
}

async function googleUpload(listId, people) {
  const cfg = await ga.readCfg(); const token = await ga.accessToken(cfg); const ver = await ga.pickVersion(token);
  const H = { Authorization: 'Bearer ' + token, 'developer-token': ga.DEV_TOKEN, 'login-customer-id': ga.MCC, 'Content-Type': 'application/json' };
  const base = 'https://googleads.googleapis.com/' + ver + '/';
  const call = async (url, body) => { const r = await fetch(base + url, { method: 'POST', headers: H, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(url.split('/').pop() + ' HTTP ' + r.status + ' ' + JSON.stringify(j).slice(0, 600)); return j; };
  const job = await call('customers/' + ACCOUNT + '/offlineUserDataJobs:create', { job: { type: 'CUSTOMER_MATCH_USER_LIST', customerMatchUserListMetadata: { userList: 'customers/' + ACCOUNT + '/userLists/' + listId } } });
  const rn = job.resourceName;
  const ops = [null].concat(people.map(p => ({ create: { userIdentifiers: [].concat(p.email ? [{ hashedEmail: hash(p.email) }] : [], p.phone ? [{ hashedPhoneNumber: hash(p.phone) }] : []) } })));
  // remove_all must be the first operation of the first request; send the rest in chunks.
  await call(rn + ':addOperations', { operations: [{ removeAll: true }], enablePartialFailure: true });
  for (let i = 1; i < ops.length; i += 5000) await call(rn + ':addOperations', { operations: ops.slice(i, i + 5000), enablePartialFailure: true });
  await call(rn + ':run', {});
  return { job: rn, sent: people.length };
}

async function metaUpload(audId, people) {
  const tok = process.env.META_ADS_EDIT_TOKEN;
  if (!tok) throw new Error('META_ADS_EDIT_TOKEN is not set');
  const data = people.map(p => [p.email ? hash(p.email) : '', p.phone ? hash(p.phone.replace('+', '')) : '']);
  let received = 0;
  for (let i = 0; i < data.length; i += 5000) {
    const body = new URLSearchParams({ payload: JSON.stringify({ schema: ['EMAIL', 'PHONE'], data: data.slice(i, i + 5000) }), access_token: tok });
    const r = await fetch('https://graph.facebook.com/v21.0/' + audId + '/users', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error('Meta HTTP ' + r.status + ' ' + JSON.stringify(j).slice(0, 600));
    received += j.num_received || 0;
  }
  return { sent: people.length, received };
}

async function run(opts) {
  opts = opts || {};
  const setRow = await rest('app_config?key=eq.ad_conversion_settings&select=value');
  const set = (setRow[0] && setRow[0].value) || {};
  const lists = await build();
  const report = { at: new Date().toISOString(), counts: { paid: lists.paid.length, upsell: lists.upsell.length } };
  if (opts.dry) return report;
  if (!set.lists_upload) { report.skipped = 'not approved yet (lists_upload off)'; }
  else {
    const L = set.lists || {};
    for (const net of ['google', 'meta']) for (const name of ['paid', 'upsell']) {
      const id = (L[net] || {})[name];
      if (!id) { report[net + '_' + name] = 'no list id yet'; continue; }
      try { report[net + '_' + name] = net === 'google' ? await googleUpload(id, lists[name]) : await metaUpload(id, lists[name]); }
      catch (e) { report[net + '_' + name] = { error: String(e.message || e).slice(0, 800) }; }
    }
  }
  await fetch(SUPA_URL + '/rest/v1/pipeline_state?on_conflict=key', { method: 'POST', headers: Object.assign(sh(), { Prefer: 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify({ key: 'customer_lists_last', value: JSON.stringify(report), updated_at: report.at }) });
  return report;
}
module.exports = { run, build };
