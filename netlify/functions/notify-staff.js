// Internal alerts (to the assigned rep, and Dennis) when a customer opens / signs a document.
// Built here so the message always carries the customer's NAME — the old GHL workflow texted
// "agreement has been opened." with no name because its merge fields never resolved.
// Public endpoint, so: only the event type + customer id + doc type come from the caller; text and
// recipients are built from our records, and each event requires the real document state.
const notify = require('./lib/notify');
const SUPA_URL = 'https://kbtobyoumvbcxfbugsid.supabase.co';
const cors = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' };
const out = (code, obj) => ({ statusCode: code, headers: cors, body: JSON.stringify(obj) });
const DEFAULT_REP = 'tech4';

// Electrician submitted Diagnostic Findings from the Ops portal → text the assigned rep + Dennis.
// State-checked (the findings must really be on the record); one alert per submission.
async function diagFindings(id, doFetch, H) {
  const get = async (path) => (await (await doFetch(SUPA_URL + '/rest/v1' + path, { headers: H })).json().catch(() => null));
  const c = ((await get('/customers?id=eq.' + id + '&select=first_name,last_name,rep_id,diag_findings&limit=1')) || [])[0];
  const f = c && c.diag_findings;
  if (!f || !f.submitted_at) return out(409, { ok: false, reason: 'state' });
  const rlKey = 'staffalert_diag_findings_' + id + '_' + String(f.submitted_at).slice(0, 19);
  const rl = ((await get('/pipeline_state?key=eq.' + encodeURIComponent(rlKey) + '&select=value')) || [])[0];
  if (rl) return out(200, { ok: true, skipped: 'already_sent' });
  // Repeat taps / quick resubmits: one alert per customer per 10 minutes. The claim is written BEFORE sending
  // (insert-or-ignore), so two calls arriving together can't both send (2026-12-04, Joanne Ehasz got 4 of each).
  const bucket = Math.floor(Date.now() / 600000);
  const prevKey = 'staffalert_diagf_' + id + '_' + (bucket - 1);
  const prev = ((await get('/pipeline_state?key=eq.' + encodeURIComponent(prevKey) + '&select=value')) || [])[0];
  if (prev) { let pv = prev.value; try { pv = typeof pv === 'string' ? JSON.parse(pv) : pv; } catch (e) {} if (pv && pv.ts && Date.now() - pv.ts < 600000) return out(200, { ok: true, skipped: 'recent' }); }
  const claimKey = 'staffalert_diagf_' + id + '_' + bucket;
  const cr = await doFetch(SUPA_URL + '/rest/v1/pipeline_state', { method: 'POST', headers: Object.assign({}, H, { Prefer: 'resolution=ignore-duplicates,return=representation' }), body: JSON.stringify({ key: claimKey, value: JSON.stringify({ ts: Date.now() }), updated_at: new Date().toISOString() }) }).catch(() => null);
  const claimed = cr && cr.ok ? await cr.json().catch(() => []) : null;
  if (Array.isArray(claimed) && !claimed.length) return out(200, { ok: true, skipped: 'recent' });
  const name = ((c.first_name || '') + ' ' + (c.last_name || '')).trim() || 'A customer';
  const fix = { swap: 'swap needed', repair: 'repair needed', nothing: 'nothing needed', unsure: 'fix not sure yet' }[f.fix] || '';
  const msg = 'Diagnostic findings are in for ' + name + (fix ? ' — ' + fix : '') + (f.cause ? ': ' + String(f.cause).slice(0, 120) : '') + '. Open the job, review the findings and photos, then BOOK THE DIAGNOSTIC EVALUATION (Results Review) with the customer and build the upgrade path.';
  const ids = [c.rep_id || DEFAULT_REP];
  if (ids.indexOf(DEFAULT_REP) === -1) ids.push(DEFAULT_REP);
  const results = [], emails = [];
  for (const tid of ids) {
    const tm = ((await get('/team_members?id=eq.' + encodeURIComponent(tid) + '&select=name,phone,email&limit=1')) || [])[0];
    if (!tm) { results.push({ to: tid, ok: false, reason: 'no_member' }); continue; }
    if (tm.email && tid !== DEFAULT_REP) emails.push(tm.email);
    if (!tm.phone) { results.push({ to: tid, ok: false, reason: 'no_phone' }); continue; }
    const r = await notify.sendSms({ phone: tm.phone, first_name: tm.name }, msg, doFetch);
    results.push({ to: tid, ok: r.ok, reason: r.reason });
  }
  emails.push(process.env.AGENT_REPORT_EMAIL || 'dennislarsen29@gmail.com');
  const seen = {}, emailResults = [];
  const lines = [msg];
  if (f.codes) lines.push('Error codes: ' + String(f.codes).slice(0, 200));
  if (f.parts) lines.push('Parts: ' + String(f.parts).slice(0, 200));
  if (f.warranty) lines.push('Warranty: ' + String(f.warranty).slice(0, 120));
  for (const em of emails) {
    if (seen[em.toLowerCase()]) continue; seen[em.toLowerCase()] = 1;
    const r = await notify.sendEmail({ email: em }, 'Diagnostic findings in: ' + name, 'Diagnostic findings', lines, { url: notify.SITE + '/portal', label: 'Open the portal' }, doFetch);
    emailResults.push({ to: em, ok: r.ok, reason: r.reason });
  }
  const anyOk = results.some(r => r.ok) || emailResults.some(r => r.ok);
  if (anyOk) {
    await doFetch(SUPA_URL + '/rest/v1/pipeline_state', { method: 'POST', headers: Object.assign({}, H, { Prefer: 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify({ key: rlKey, value: JSON.stringify({ ts: Date.now() }), updated_at: new Date().toISOString() }) }).catch(() => {});
  } else if (Array.isArray(claimed) && claimed.length) {
    // nothing went out: release the claim so a retry can send
    await doFetch(SUPA_URL + '/rest/v1/pipeline_state?key=eq.' + encodeURIComponent(claimKey), { method: 'DELETE', headers: H }).catch(() => {});
  }
  return out(200, { ok: anyOk, results, emailResults });
}

// Ops partner priced the repair from the Ops portal → text the assigned rep + Dennis. State-checked; one alert per quote.
async function repairQuote(id, doFetch, H) {
  const get = async (path) => (await (await doFetch(SUPA_URL + '/rest/v1' + path, { headers: H })).json().catch(() => null));
  const c = ((await get('/customers?id=eq.' + id + '&select=first_name,last_name,rep_id,diag_findings&limit=1')) || [])[0];
  const q = c && c.diag_findings && c.diag_findings.repair_quote;
  if (!q || !q.amount || !q.quoted_at) return out(409, { ok: false, reason: 'state' });
  const rlKey = 'staffalert_repair_quote_' + id + '_' + String(q.quoted_at).slice(0, 19);
  const rl = ((await get('/pipeline_state?key=eq.' + encodeURIComponent(rlKey) + '&select=value')) || [])[0];
  if (rl) return out(200, { ok: true, skipped: 'already_sent' });
  const name = ((c.first_name || '') + ' ' + (c.last_name || '')).trim() || 'A customer';
  const msg = (q.by || 'The Ops partner') + ' priced the repair for ' + name + ': $' + Number(q.amount).toLocaleString('en-US') + (q.start ? ' (can start ' + q.start + ')' : '') + '. Open the job to build the customer proposal.';
  const ids = [c.rep_id || DEFAULT_REP];
  if (ids.indexOf(DEFAULT_REP) === -1) ids.push(DEFAULT_REP);
  const results = [];
  for (const tid of ids) {
    const tm = ((await get('/team_members?id=eq.' + encodeURIComponent(tid) + '&select=name,phone,email&limit=1')) || [])[0];
    if (!tm || (!tm.phone && !tm.email)) { results.push({ to: tid, ok: false, reason: 'no_phone' }); continue; }
    let r = { ok: false, reason: 'no_phone' };
    if (tm.phone) r = await notify.sendSms({ phone: tm.phone, first_name: tm.name }, msg, doFetch);
    // Email copy: a text can be accepted by GHL and still never reach the phone (carrier filtering).
    let em = { ok: false };
    if (tm.email) em = await notify.sendEmail({ email: tm.email }, (ev === 'document_opened' ? 'Opened: ' : 'Signed: ') + name + ' \u2014 ' + docLabel, 'Document update', [msg], { url: notify.SITE + '/portal', label: 'Open the portal' }, doFetch).catch(function () { return { ok: false }; });
    results.push({ to: tid, ok: r.ok || em.ok, reason: r.reason });
  }
  if (results.some(r => r.ok)) {
    await doFetch(SUPA_URL + '/rest/v1/pipeline_state', { method: 'POST', headers: Object.assign({}, H, { Prefer: 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify({ key: rlKey, value: { at: new Date().toISOString() } }) });
  }
  return out(200, { ok: results.some(r => r.ok), results });
}

// An Ops partner checked in at a diagnostic job (portal check-in writes a "📍 Check-in" note).
// State-checked against that note (must be this job, recent, by someone other than staff alerts),
// one alert per check-in. SMS + email to the assigned Tech and to Dennis (admin).
async function opsCheckin(id, doFetch, H) {
  const get = async (path) => (await (await doFetch(SUPA_URL + '/rest/v1' + path, { headers: H })).json().catch(() => null));
  const c = ((await get('/customers?id=eq.' + id + '&select=first_name,last_name,rep_id,assigned_ops,sold_type,notes&limit=1')) || [])[0];
  if (!c || !c.assigned_ops || !c.sold_type) return out(409, { ok: false, reason: 'state' });
  let notes = []; try { notes = JSON.parse(c.notes || '[]'); } catch (e) { notes = []; }
  const ci = (Array.isArray(notes) ? notes : []).filter(n => n && String(n.by || '').indexOf('📍 Check-in') === 0).pop();
  if (!ci || !ci.ts || Date.now() - new Date(ci.ts).getTime() > 15 * 60000) return out(409, { ok: false, reason: 'no_recent_checkin' });
  const rlKey = 'staffalert_ops_checkin_' + id + '_' + String(ci.ts).slice(0, 19);
  const rl = ((await get('/pipeline_state?key=eq.' + encodeURIComponent(rlKey) + '&select=value')) || [])[0];
  if (rl) return out(200, { ok: true, skipped: 'already_sent' });
  const partner = String(ci.by).replace(/^📍 Check-in\s*[—-]\s*/, '').trim() || 'The Ops partner';
  const name = ((c.first_name || '') + ' ' + (c.last_name || '')).trim() || 'a customer';
  const t = String(ci.text || '');
  const dm = t.match(/\|\s*([^|]*from the address[^|]*)/);
  const late = /LATE check-in/.test(t) ? ' (late)' : '';
  const far = /NOT at the address yet/.test(t) ? ' ⚠ not at the address yet' : '';
  const when = new Date(ci.ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' });
  const msg = partner + ' checked in at ' + name + "'s diagnostic" + late + ' at ' + when + '.' + (dm ? ' ' + dm[1].trim() + '.' : '') + far + ' Notes and findings will follow in the job.';
  const ids = [c.rep_id || DEFAULT_REP]; if (ids.indexOf(DEFAULT_REP) === -1) ids.push(DEFAULT_REP);
  const results = [], emails = [];
  for (const tid of ids) {
    const tm = ((await get('/team_members?id=eq.' + encodeURIComponent(tid) + '&select=name,phone,email&limit=1')) || [])[0];
    if (!tm) { results.push({ to: tid, ok: false, reason: 'no_member' }); continue; }
    if (tm.email && tid !== DEFAULT_REP) emails.push(tm.email);
    if (!tm.phone) { results.push({ to: tid, ok: false, reason: 'no_phone' }); continue; }
    const r = await notify.sendSms({ phone: tm.phone, first_name: tm.name }, msg, doFetch);
    results.push({ to: tid, ok: r.ok, reason: r.reason });
  }
  emails.push(process.env.AGENT_REPORT_EMAIL || 'dennislarsen29@gmail.com');
  const sent = {}; const emailResults = [];
  for (const em of emails) {
    if (sent[em.toLowerCase()]) continue; sent[em.toLowerCase()] = 1;
    const r = await notify.sendEmail({ email: em }, partner + ' checked in: ' + name, 'Ops check-in', [msg, 'Open the job in the portal to see their notes and diagnostic findings as they come in.'], { url: notify.SITE + '/portal', label: 'Open the portal' }, doFetch);
    emailResults.push({ to: em, ok: r.ok, reason: r.reason });
  }
  const anyOk = results.some(r => r.ok) || emailResults.some(r => r.ok);
  if (anyOk) await doFetch(SUPA_URL + '/rest/v1/pipeline_state', { method: 'POST', headers: Object.assign({}, H, { Prefer: 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify({ key: rlKey, value: JSON.stringify({ ts: Date.now() }), updated_at: new Date().toISOString() }) }).catch(() => {});
  return out(200, { ok: anyOk, results, emailResults });
}

exports.handler = async function (event, context, deps) {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return out(405, { error: 'Method Not Allowed' });
  const KEY = process.env.SUPA_SERVICE_KEY;
  if (!KEY) return out(500, { error: 'Server misconfigured' });
  const doFetch = (deps && deps.fetch) || fetch;
  const H = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' };
  let b; try { b = JSON.parse(event.body); } catch (e) { return out(400, { error: 'Invalid JSON' }); }
  const ev = b.event, id = String(b.customerId || ''), docType = String(b.docType || '');
  if (['document_opened', 'document_signed', 'diag_findings', 'ops_checkin', 'repair_quote'].indexOf(ev) === -1) return out(400, { error: 'Unknown event' });
  if (!/^[0-9a-fA-F-]{36}$/.test(id) || (ev !== 'diag_findings' && ev !== 'ops_checkin' && ev !== 'repair_quote' && !/^[a-z0-9_]{1,60}$/.test(docType))) return out(400, { error: 'Bad request' });

  if (ev === 'diag_findings') return diagFindings(id, doFetch, H);
  if (ev === 'repair_quote') return repairQuote(id, doFetch, H);
  if (ev === 'ops_checkin') return opsCheckin(id, doFetch, H);

  const get = async (path) => (await (await doFetch(SUPA_URL + '/rest/v1' + path, { headers: H })).json().catch(() => null));
  const c = ((await get('/customers?id=eq.' + id + '&select=first_name,last_name,rep_id&limit=1')) || [])[0];
  const d = ((await get('/deal_documents?customer_id=eq.' + id + '&doc_type=eq.' + docType + '&select=status,data&limit=1')) || [])[0];
  if (!c || !d) return out(404, { ok: false });
  if (ev === 'document_opened' && d.status !== 'reviewed' && d.status !== 'pending') return out(409, { ok: false, reason: 'state' });
  if (ev === 'document_signed' && d.status !== 'signed' && d.status !== 'customer_signed') return out(409, { ok: false, reason: 'state' });

  // One alert per event per document (opened is fired from the client; guard replays).
  const rlKey = 'staffalert_' + ev + '_' + id + '_' + docType;
  const rl = ((await get('/pipeline_state?key=eq.' + encodeURIComponent(rlKey) + '&select=value')) || [])[0];
  if (rl) return out(200, { ok: true, skipped: 'already_sent' });

  const dt = ((await get('/document_templates?doc_type=eq.' + docType + '&select=label&limit=1')) || [])[0];
  const docLabel = (dt && dt.label) || ({ cpuc_guide: 'CPUC Consumer Guide', tesla_sdcp: 'Tesla SDCP Agreement' })[docType] || docType.replace(/_/g, ' ');
  const name = ((c.first_name || '') + ' ' + (c.last_name || '')).trim() || 'A customer';
  const msg = ev === 'document_opened'
    ? name + ' just opened the ' + docLabel + ' to sign.'
    : (d.status === 'customer_signed'
      ? name + ' signed the ' + docLabel + ' first \u2014 your Tech signature is still needed. Open the lead and tap Proceed.'
      : name + ' signed the ' + docLabel + '. \u2705');

  const ids = [c.rep_id || DEFAULT_REP];
  if (ids.indexOf(DEFAULT_REP) === -1) ids.push(DEFAULT_REP);
  const results = [];
  for (const tid of ids) {
    const tm = ((await get('/team_members?id=eq.' + encodeURIComponent(tid) + '&select=name,phone,email&limit=1')) || [])[0];
    if (!tm || (!tm.phone && !tm.email)) { results.push({ to: tid, ok: false, reason: 'no_phone' }); continue; }
    let r = { ok: false, reason: 'no_phone' };
    if (tm.phone) r = await notify.sendSms({ phone: tm.phone, first_name: tm.name }, msg, doFetch);
    // Email copy: a text can be accepted by GHL and still never reach the phone (carrier filtering).
    let em = { ok: false };
    if (tm.email) em = await notify.sendEmail({ email: tm.email }, (ev === 'document_opened' ? 'Opened: ' : 'Signed: ') + name + ' \u2014 ' + docLabel, 'Document update', [msg], { url: notify.SITE + '/portal', label: 'Open the portal' }, doFetch).catch(function () { return { ok: false }; });
    results.push({ to: tid, ok: r.ok || em.ok, reason: r.reason });
  }
  if (results.some(r => r.ok)) {
    await doFetch(SUPA_URL + '/rest/v1/pipeline_state', { method: 'POST', headers: Object.assign({}, H, { Prefer: 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify({ key: rlKey, value: JSON.stringify({ ts: Date.now() }), updated_at: new Date().toISOString() }) }).catch(() => {});
  }
  return out(200, { ok: results.some(r => r.ok), results });
};
