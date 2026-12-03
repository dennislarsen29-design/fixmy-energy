// lib/ad-conversions.js — tell Google and Meta what happened AFTER the booking
// (2026-12-02, per Dennis). Two events per lead:
//   held = the evaluation actually happened     sold = the job sold (with its value)
// Google: offline click conversions (gclid / gbraid / wbraid, clicks < 90 days old).
// Meta:   Conversions API custom events QualifiedLead / JobSold (events < 7 days old).
// Nothing is sent until Dennis approves: app_config 'ad_conversion_settings'
//   { google_upload:false, meta_send:false, google_actions:{ held:'<id>', sold:'<id>' } }
// Each event goes once; what was sent is kept in pipeline_state 'ad_conversions_sent'.
const ga = require('./google-ads');
const { sendMetaEvent } = require('./meta-capi');
const SUPA_URL = process.env.SUPABASE_URL || 'https://kbtobyoumvbcxfbugsid.supabase.co';
const SUPA_KEY = process.env.SUPA_SERVICE_KEY;
const ACCOUNT = '9678393097';
const sh = () => ({ apikey: SUPA_KEY, Authorization: 'Bearer ' + SUPA_KEY, 'Content-Type': 'application/json' });
const DAY = 86400000;
const META_SOURCES = /^(fb|ig|facebook|instagram|meta)$/i;

async function rest(path) {
  const r = await fetch(SUPA_URL + '/rest/v1/' + path, { headers: sh() });
  if (!r.ok) throw new Error(path.split('?')[0] + ' HTTP ' + r.status);
  return r.json();
}
async function readState(key) {
  const rows = await rest('pipeline_state?key=eq.' + key + '&select=value');
  if (!rows[0]) return null;
  const v = rows[0].value;
  try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return null; }
}
async function writeState(key, value) {
  await fetch(SUPA_URL + '/rest/v1/pipeline_state?on_conflict=key', {
    method: 'POST', headers: Object.assign(sh(), { Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify({ key, value: JSON.stringify(value), updated_at: new Date().toISOString() })
  });
}

// Solar Review's value for a sold job (what we earn, never the customer price for a pass-through sale).
function jobValue(c, revenue) {
  const n = x => parseFloat(x) || 0;
  if (c.sold_type === 'battery_retrofit' && n(c.br_revenue) > 0 && n(c.br_redline) > 0) return Math.max(0, n(c.br_revenue) - n(c.br_redline));
  if (c.sold_type === 'new_solar' && n(c.ns_base_ppw) > 0 && n(c.system_size) > 0) {
    const net = n(c.ns_base_ppw) - (n(c.ns_redline_ppw) - n(c.ns_dc_bonus_ppw));
    return Math.max(0, net * n(c.system_size) * 1000);
  }
  return Math.max(0, revenue || 0);
}
const EVAL_DONE_AX = ['ns_welcome_scheduled','ns_welcome_rescheduled','ns_welcome_closed','ns_button_up','ns_permit_submitted','ns_install_scheduled','ns_pto'];

// Build every event that has happened, from the records only.
async function collect() {
  const since = new Date(Date.now() - 95 * DAY).toISOString();
  const cols = 'id,first_name,last_name,email,phone,created_at,gclid,gbraid,wbraid,fbclid,utm_source,landing_page,lead_source,lead_category,step,solar_status,sold_type,sold_at,diagnostic_date,br_revenue,br_redline,ns_base_ppw,ns_redline_ppw,ns_dc_bonus_ppw,system_size,archived,dnc,disposition_exit';
  // Only leads that came from an ad or the website (the database returns at most 1,000 rows
  // per request, and the last 95 days hold ~22k Black Box rows that never qualify).
  const tagged = 'or(gclid.not.is.null,gbraid.not.is.null,wbraid.not.is.null,fbclid.not.is.null,utm_source.not.is.null,landing_page.not.is.null,lead_source.eq.inbound_web)';
  const leads = await rest('customers?select=' + cols + '&created_at=gte.' + since + '&and=(or(archived.is.null,archived.eq.false),' + tagged + ')&order=created_at.desc&limit=1000');
  const ids = leads.map(c => c.id);
  const rev = {}, held = {};
  for (let i = 0; i < ids.length; i += 150) {
    const chunk = ids.slice(i, i + 150).join(',');
    (await rest('payments?select=customer_id,amount&category=eq.revenue&customer_id=in.(' + chunk + ')'))
      .forEach(p => { rev[p.customer_id] = (rev[p.customer_id] || 0) + (parseFloat(p.amount) || 0); });
    (await rest('appointments?select=customer_id,starts_at,event_type,status&status=eq.completed&event_type=in.("Solar Evaluation","Virtual Solar Evaluation")&customer_id=in.(' + chunk + ')'))
      .forEach(a => { if (!held[a.customer_id] || a.starts_at < held[a.customer_id]) held[a.customer_id] = a.starts_at; });
  }
  const now = Date.now(), out = [];
  for (const c of leads) {
    const google = !!(c.gclid || c.gbraid || c.wbraid);
    const meta = !!(c.fbclid || META_SOURCES.test(c.utm_source || '') || c.landing_page || c.lead_source === 'inbound_web');
    if (!google && !meta) continue;
    let heldAt = held[c.id] || null;
    if (!heldAt && c.diagnostic_date && new Date(c.diagnostic_date).getTime() < now) {
      const ax = c.lead_category === 'new_solar';
      const past = ax ? EVAL_DONE_AX.indexOf(c.solar_status) > -1 : ((c.step || 1) >= 3 && (c.step || 1) !== 7);
      if (past || c.sold_type) heldAt = c.diagnostic_date;
    }
    if (!heldAt && c.sold_type && c.sold_at) heldAt = c.sold_at;
    const ev = [];
    if (heldAt) ev.push({ kind: 'held', at: heldAt });
    if (c.sold_type && c.sold_at) ev.push({ kind: 'sold', at: c.sold_at, value: Math.round(jobValue(c, rev[c.id]) * 100) / 100 });
    ev.forEach(e => {
      // A conversion can't be earlier than the click; the lead's creation is the latest safe floor.
      if (new Date(e.at).getTime() < new Date(c.created_at).getTime()) e.at = new Date(new Date(c.created_at).getTime() + 60000).toISOString();
      out.push(Object.assign({ c, google, meta }, e));
    });
  }
  return out;
}

const gTime = iso => new Date(iso).toISOString().replace('T', ' ').slice(0, 19) + '+00:00';

async function uploadGoogle(list, actions) {
  const cfg = await ga.readCfg();
  const token = await ga.accessToken(cfg);
  const ver = await ga.pickVersion(token);
  const convs = list.map(e => {
    const x = { conversionAction: 'customers/' + ACCOUNT + '/conversionActions/' + actions[e.kind], conversionDateTime: gTime(e.at), orderId: e.c.id + '-' + e.kind, currencyCode: 'USD' };
    if (e.c.gclid) x.gclid = e.c.gclid; else if (e.c.gbraid) x.gbraid = e.c.gbraid; else x.wbraid = e.c.wbraid;
    x.conversionValue = e.kind === 'sold' && e.value > 0 ? e.value : 1;
    return x;
  });
  const r = await fetch('https://googleads.googleapis.com/' + ver + '/customers/' + ACCOUNT + ':uploadClickConversions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'developer-token': ga.DEV_TOKEN, 'login-customer-id': ga.MCC, 'Content-Type': 'application/json' },
    body: JSON.stringify({ conversions: convs, partialFailure: true })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, http: r.status, error: JSON.stringify(j).slice(0, 1500), failed: list.map((_, i) => i) };
  // partialFailureError lists the failed operation indexes.
  const failed = new Set(), why = [];
  ((j.partialFailureError && j.partialFailureError.details) || []).forEach(d => (d.errors || []).forEach(er => {
    const idx = er.location && er.location.fieldPathElements && er.location.fieldPathElements.find(f => f.fieldName === 'conversions');
    if (idx && idx.index != null) failed.add(idx.index);
    why.push((er.message || '') + ' ' + JSON.stringify(er.errorCode || {}));
  }));
  return { ok: true, failed: [...failed], errors: why.slice(0, 20) };
}

async function run(opts) {
  opts = opts || {};
  const settingsRow = await rest('app_config?key=eq.ad_conversion_settings&select=value');
  const set = (settingsRow[0] && settingsRow[0].value) || {};
  const sent = (await readState('ad_conversions_sent')) || { google: {}, meta: {} };
  sent.google = sent.google || {}; sent.meta = sent.meta || {};
  const events = await collect();
  const now = Date.now();
  const gList = events.filter(e => e.google && !sent.google[e.c.id + ':' + e.kind] && now - new Date(e.c.created_at).getTime() < 89 * DAY);
  const mList = events.filter(e => e.meta && !sent.meta[e.c.id + ':' + e.kind] && now - new Date(e.at).getTime() < 6.5 * DAY
    && !e.c.dnc && e.c.disposition_exit !== 'dead' && (e.c.email || e.c.phone));
  const report = { at: new Date().toISOString(), dry: !!opts.dry,
    google: { ready: gList.length, sold_value: gList.filter(e => e.kind === 'sold').reduce((a, e) => a + (e.value || 0), 0) },
    meta: { ready: mList.length } };
  if (opts.dry) {
    report.google.preview = gList.map(e => ({ id: e.c.id, kind: e.kind, at: e.at, value: e.value || null }));
    report.meta.preview = mList.map(e => ({ id: e.c.id, kind: e.kind, at: e.at, value: e.value || null }));
    return report;
  }
  // Google
  const acts = set.google_actions || {};
  if (!set.google_upload) report.google.skipped = 'not approved yet (google_upload off)';
  else if (!acts.held || !acts.sold) report.google.skipped = 'conversion actions not set up';
  else if (gList.length) {
    try {
      const g = await uploadGoogle(gList, acts);
      const bad = new Set(g.failed || []);
      gList.forEach((e, i) => { if (!bad.has(i)) sent.google[e.c.id + ':' + e.kind] = report.at; });
      report.google.sent = gList.length - bad.size; report.google.failed = bad.size;
      if (!g.ok || (g.errors && g.errors.length)) report.google.errors = g.errors || [g.error];
    } catch (e) { report.google.error = String(e.message || e).slice(0, 800); }
  }
  // Meta
  if (!set.meta_send) report.meta.skipped = 'not approved yet (meta_send off)';
  else {
    let ok = 0, bad = 0;
    for (const e of mList) {
      const c = e.c;
      const r = await sendMetaEvent({
        eventName: e.kind === 'sold' ? 'JobSold' : 'QualifiedLead', eventId: e.kind + '_' + c.id, eventTime: e.at,
        actionSource: 'system_generated', email: c.email, phone: c.phone, firstName: c.first_name, lastName: c.last_name,
        fbc: c.fbclid ? 'fb.1.' + new Date(c.created_at).getTime() + '.' + c.fbclid : undefined,
        value: e.kind === 'sold' ? (e.value || 0) : undefined,
        customData: { job_type: c.sold_type || c.lead_category || 'fixmy' }
      });
      if (r && r.ok) { ok++; sent.meta[c.id + ':' + e.kind] = report.at; } else bad++;
      if (r && r.skipped) { report.meta.skipped = 'META_CAPI_TOKEN not set'; break; }
    }
    report.meta.sent = ok; report.meta.failed = bad;
  }
  sent.last_run = report;
  await writeState('ad_conversions_sent', sent);
  return report;
}
module.exports = { run, collect, jobValue };
