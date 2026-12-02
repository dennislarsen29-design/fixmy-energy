// lead-dedupe.js — merge a just-created lead into an existing copy of the SAME person.
//
// Why (2026-12-02, Kelsey Burchard): one /book visit fired a partial capture and the
// submit 0.3s apart. The submit's lookup ran before the partial's row existed, so it
// inserted a second row. The booking landed on one copy and the photos on the other.
//
// mergeRecent(newId): after any website/booking insert, look for another open lead with
// the same email or the same 10-digit phone created in the last 30 minutes. If found,
// the OLDER row is kept, the new row's facts fill only blanks on it (appointment fields
// too), notes are combined, photos / appointments / activity / evaluations / documents
// are moved over, and the new row is archived with a note. Returns the id to use.
// Never throws: on any failure it returns newId unchanged.

const SUPA_URL = process.env.SUPA_URL || 'https://kbtobyoumvbcxfbugsid.supabase.co';
const WINDOW_MIN = 30;

const FILL = ['first_name','last_name','email','phone','address','access_code','diagnostic_date',
  'arrival_window','arrival_end','ghl_appointment_id','lat','lng','utm_source','utm_medium',
  'utm_campaign','utm_content','utm_term','gclid','gbraid','wbraid','fbclid','landing_page',
  'referred_by','referred_by_customer_id','monthly_bill','eval_mode','eval_distance_mi','rep_id'];

function headers(key) {
  return { 'Content-Type': 'application/json', apikey: key, Authorization: 'Bearer ' + key };
}
const digits10 = v => { const d = String(v || '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; };
function parseNotes(v) {
  if (!v) return [];
  try { const a = JSON.parse(v); return Array.isArray(a) ? a : [{ ts: null, by: 'Legacy', text: String(v) }]; }
  catch (e) { return [{ ts: null, by: 'Legacy', text: String(v) }]; }
}

async function mergeRecent(newId, opts) {
  const key = (opts && opts.key) || process.env.SUPA_SERVICE_KEY || process.env.SUPA_KEY;
  if (!newId || !key) return newId;
  const H = headers(key);
  const get = async (q) => { const r = await fetch(SUPA_URL + '/rest/v1/' + q, { headers: H }); return r.ok ? r.json() : []; };
  const patch = (q, body) => fetch(SUPA_URL + '/rest/v1/' + q, { method: 'PATCH', headers: Object.assign({}, H, { Prefer: 'return=minimal' }), body: JSON.stringify(body) });
  try {
    const me = (await get('customers?id=eq.' + newId + '&select=*&limit=1'))[0];
    if (!me || me.archived || me.sold_type) return newId;
    const email = (me.email || '').trim().toLowerCase();
    const ph = digits10(me.phone) || digits10(me.access_code);
    if (!email && !ph) return newId;
    const since = new Date(Date.now() - WINDOW_MIN * 60000).toISOString();
    const ors = [];
    if (email) ors.push('email.ilike.' + encodeURIComponent(email));
    if (ph) ors.push('access_code.eq.' + ph, 'phone.like.*' + ph.slice(-7));
    const rows = await get('customers?select=*&id=neq.' + newId + '&archived=is.false&created_at=gte.' + encodeURIComponent(since)
      + '&or=(' + ors.join(',') + ')&order=created_at.asc&limit=10');
    // Same person = same email, or same 10-digit phone, AND not a different house.
    const sameHouse = (a, b) => { const k = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12); return !a || !b || k(a) === k(b); };
    const match = rows.find(r => !r.sold_type && sameHouse(r.address, me.address) && (
      (email && (r.email || '').trim().toLowerCase() === email) ||
      (ph && (digits10(r.phone) === ph || digits10(r.access_code) === ph))));
    if (!match) return newId;
    const keepId = match.id;

    const up = {};
    FILL.forEach(f => { if ((match[f] == null || match[f] === '') && me[f] != null && me[f] !== '') up[f] = me[f]; });
    if ((me.step || 1) > (match.step || 1)) up.step = me.step;
    if (match.partial_capture && !me.partial_capture) up.partial_capture = false;
    const seen = {};
    const notes = parseNotes(match.notes).concat(parseNotes(me.notes)).filter(n => {
      const k = (n.ts || '') + '|' + (n.by || '') + '|' + (n.text || ''); if (seen[k]) return false; seen[k] = 1; return true;
    }).sort((a, b) => String(a.ts || '').localeCompare(String(b.ts || '')));
    notes.push({ ts: new Date().toISOString(), by: 'System', text: 'Merged a duplicate lead created by the same visit (' + String(newId).slice(0, 8) + ').' });
    up.notes = JSON.stringify(notes);
    await patch('customers?id=eq.' + keepId, up);

    // Move everything attached to the duplicate.
    await patch('job_photos?job_id=eq.' + newId, { job_id: keepId });
    await patch('job_photos?customer_id=eq.' + newId, { customer_id: keepId });
    for (const t of ['appointments', 'lead_activity', 'deal_documents']) {
      try { await patch(t + '?customer_id=eq.' + newId, { customer_id: keepId }); } catch (e) {}
    }
    try {
      const ev = await get('lead_evaluations?customer_id=eq.' + keepId + '&select=id&limit=1');
      if (!ev.length) await patch('lead_evaluations?customer_id=eq.' + newId, { customer_id: keepId });
    } catch (e) {}

    await patch('customers?id=eq.' + newId, {
      archived: true,
      notes: JSON.stringify(parseNotes(me.notes).concat([{ ts: new Date().toISOString(), by: 'System', text: 'Duplicate — merged into lead ' + String(keepId).slice(0, 8) + '.' }])),
    });
    console.log('[lead-dedupe] merged', newId, 'into', keepId);
    return keepId;
  } catch (e) {
    console.warn('[lead-dedupe] skipped:', e && e.message);
    return newId;
  }
}

module.exports = { mergeRecent };
