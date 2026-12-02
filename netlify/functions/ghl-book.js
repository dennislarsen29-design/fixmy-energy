// GHL Booking — find/create contact, book appointment, update Supabase.
// POST /.netlify/functions/ghl-book
// Body: { firstName, lastName, phone, email, address, startISO, endISO }

const { sendMetaEvent } = require('./lib/meta-capi');

const GHL_BASE    = 'https://services.leadconnectorhq.com';
// "Evaluation" calendar — the initial Tech visit booked from /book (NOT the post-payment Diagnostic visit).
const CALENDAR_ID = process.env.GHL_EVAL_CALENDAR_ID || 'UjlvHxE8AlyhG5frBkqr';
const SUPA_URL    = process.env.SUPABASE_URL || 'https://kbtobyoumvbcxfbugsid.supabase.co';
const SUPA_KEY    = process.env.SUPABASE_ANON_KEY || process.env.SUPA_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtidG9ieW91bXZiY3hmYnVnc2lkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ1NjY5MDcsImV4cCI6MjA5MDE0MjkwN30.nLE0TlMu43E4dNRxxjoc6P1OQMjfwXgonbA2MrCCrhk';

const cors = {
  'Content-Type':                'application/json',
  'Access-Control-Allow-Origin': '*',
};

// GHL rejects appointment creation with 422 "A team member needs to be selected"
// when assignedUserId is missing on calendars that require one (the Evaluation
// calendar does). Resolve it once: prefer an explicit env override, else read the
// calendar's own first assigned team member. Cached across warm invocations.
let cachedEvalUserId;
async function resolveAssignedUserId(ghlHeaders) {
  if (process.env.GHL_EVAL_USER_ID) return process.env.GHL_EVAL_USER_ID;
  if (cachedEvalUserId !== undefined) return cachedEvalUserId;
  cachedEvalUserId = null;
  try {
    const resp = await fetch(`${GHL_BASE}/calendars/${CALENDAR_ID}`, { headers: ghlHeaders });
    const data = await resp.json();
    const members = data?.calendar?.teamMembers || data?.teamMembers || [];
    if (members.length && members[0].userId) cachedEvalUserId = members[0].userId;
    else console.error('resolveAssignedUserId: no team member on calendar', CALENDAR_ID);
  } catch (e) {
    console.error('resolveAssignedUserId failed:', e.message);
  }
  return cachedEvalUserId;
}

exports.handler = async function(event) {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };
  if (event.httpMethod !== 'POST')
    return { statusCode: 405, headers: cors, body: JSON.stringify({ error: 'Method Not Allowed' }) };

  const apiKey     = process.env.GHL_API_KEY;
  const locationId = process.env.GHL_LOCATION_ID;
  if (!apiKey || !locationId)
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: 'Missing GHL env vars' }) };

  let payload;
  try { payload = JSON.parse(event.body); } catch(e) {
    return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Invalid JSON' }) };
  }

  const { firstName, lastName, phone, email, address, startISO, endISO, customerId, fbp, fbc, notify, virtual } = payload;
  if (!startISO || (!phone && !email))
    return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'startISO + phone or email required' }) };

  // A phone that is present but not a real number (e.g. "858") is refused so nobody is booked with no way to reach them.
  if (phone && String(phone).replace(/\D/g, '').replace(/^1(?=\d{10})/, '').length < 10)
    return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Please enter a full 10-digit phone number.' }) };

  // Setter-entered leads (Ronda's mail/phone-sourced appointments, etc.) still need
  // a real GHL calendar appointment so ops/techs see them — they just must not
  // trigger the calendar's automated confirmation SMS/email, since the homeowner
  // hasn't actually confirmed anything themselves yet. Callers opt out per-booking
  // with { notify: false }; every other caller (public /book, dialer, Doors,
  // admin re-book) is unaffected and keeps the existing toNotify:true behavior.
  // Virtual Solar Evaluation (2026-10-24): 50+ miles out -> a 45-minute Google Meet call, exact start time.
  // GHL's own calendar confirmation/workflow talks about a technician ARRIVING, which is wrong for a
  // video call, so GHL's automation is suppressed (toNotify:false + the same 'no-automation' tag the
  // workflow already filters on) and our own SMS/email with the Meet link is sent below instead.
  const isVirtual = virtual === true;
  const shouldNotify = notify !== false && !isVirtual;
  const apptEndISO = isVirtual ? new Date(new Date(startISO).getTime() + 45 * 60000).toISOString() : endISO;

  const ghlHeaders = {
    'Content-Type': 'application/json',
    Authorization:  `Bearer ${apiKey}`,
    Version:        '2021-07-28',
  };

  // ── 1. Upsert GHL contact (single call — more reliable than search+create) ──
  let contactId;
  try {
    const upsertResp = await fetch(`${GHL_BASE}/contacts/upsert`, {
      method:  'POST',
      headers: ghlHeaders,
      body:    JSON.stringify({
        locationId,
        firstName: firstName || '',
        lastName:  lastName  || '',
        email:     email     || undefined,
        phone:     phone     || undefined,
        address1:  address   || undefined,
        // 'no-automation' matches the tag already sent on the manual-entry setter
        // path below (GHL_WEBHOOK) — lets any GHL Workflow keyed off this calendar's
        // "Appointment Booked" trigger filter these out too, in case that calendar's
        // confirmation is workflow-driven rather than (or in addition to) the
        // calendar's own Notifications-tab template that toNotify gates directly.
        tags:      shouldNotify ? ['booking-confirmed'] : ['booking-confirmed', 'no-automation'],
      }),
    });
    const upsertData = await upsertResp.json();
    contactId = upsertData?.contact?.id;
    if (!contactId) throw new Error('No contactId: ' + JSON.stringify(upsertData).slice(0, 200));
  } catch(e) {
    console.error('GHL contact upsert failed:', e.message);
    return { statusCode: 502, headers: cors, body: JSON.stringify({ error: 'GHL contact upsert failed', detail: e.message }) };
  }

  // contacts/upsert's `tags` array only reliably lands on a brand-new contact —
  // confirmed live 2026-08-17: an existing contact (re-upserted, as most repeat
  // bookings are) kept only its original tags and never gained 'no-automation'
  // even though it was in the upsert body. The dedicated add-tags endpoint works
  // on both new and existing contacts, so call it explicitly instead of trusting
  // upsert to append. Non-blocking — a tag failure must never stop the booking.
  // tagResult rides back in the response body (not just console.log) so the
  // caller — and Dennis, live, via the portal — can see exactly what GHL did
  // without needing Netlify function log access.
  let tagResult = null;
  if (!shouldNotify) {
    try {
      const tagResp = await fetch(`${GHL_BASE}/contacts/${contactId}/tags`, {
        method: 'POST',
        headers: ghlHeaders,
        body: JSON.stringify({ tags: ['no-automation'] }),
      });
      const tagData = await tagResp.json().catch(function(){ return {}; });
      tagResult = { ok: tagResp.ok, status: tagResp.status, tags: tagData?.tags || tagData?.contact?.tags || null, raw: JSON.stringify(tagData).slice(0, 300) };
      if (!tagResp.ok) console.warn('GHL add-tags failed:', tagResp.status, tagResult.raw);
    } catch(e) {
      tagResult = { ok: false, error: e.message };
      console.warn('GHL add-tags error:', e.message);
    }
  }

  // ── 2. Book appointment ────────────────────────────────────────────────────
  const assignedUserId = await resolveAssignedUserId(ghlHeaders);
  let appointmentId;
  let apptError = null;
  const virtualMeetUrl = (virtual === true) ? (require('./lib/virtual-meet').meetFor({}) || '') : '';
  try {
    const apptResp = await fetch(`${GHL_BASE}/calendars/events/appointments`, {
      method:  'POST',
      headers: ghlHeaders,
      body:    JSON.stringify({
        calendarId:          CALENDAR_ID,
        locationId,
        contactId,
        assignedUserId:      assignedUserId || undefined,
        startTime:           startISO,
        endTime:             apptEndISO,
        // Virtual (self-service / remote-assist) evaluations always start with "Virtual" so the team and customer can tell them apart on the calendar.
        title:               `${virtual === true ? 'Virtual Solar Evaluation' : 'Solar Evaluation'} — ${(firstName || '')} ${(lastName || '')}`.trim(),
        // Virtual evaluations: the calendar invite's location is the Google Meet link (not the customer's home),
        // so it shows on the invite the customer and team open. No link configured -> a plain note, never an invented URL.
        meetingLocationType: (virtual === true && virtualMeetUrl) ? 'custom' : 'default',
        address:             virtual === true
                               ? (virtualMeetUrl || 'Virtual evaluation: Google Meet link is sent by text and email')
                               : (address || undefined),
        // The customer's address and contact details go in the description for the team.
        description:         virtual === true
                               ? ('Virtual Solar Evaluation (45 min, Google Meet).' + (virtualMeetUrl ? '\nJoin: ' + virtualMeetUrl : '') + '\nCustomer address: ' + (address || 'n/a') + '\nPhone: ' + (phone || 'n/a') + '\nEmail: ' + (email || 'n/a'))
                               : undefined,
        // Manual/override times (Black Box Dialer, editor) aren't validated free
        // slots and can fall outside the calendar's configured availability, so
        // GHL would silently reject them. These flags let an API booking land at
        // any time, and toNotify fires the calendar's confirmation SMS/email
        // automations (which otherwise default off for API-created appointments).
        ignoreDateRange:          true,
        ignoreFreeSlotValidation: true,
        toNotify:                 shouldNotify,
      }),
    });
    const apptData = await apptResp.json();
    appointmentId  = apptData?.id || apptData?.event?.id;
    if (!apptResp.ok || !appointmentId) {
      apptError = { status: apptResp.status, body: JSON.stringify(apptData).slice(0, 400) };
      console.error('GHL appointment failed', apptResp.status, JSON.stringify(apptData).slice(0, 400));
    } else {
      console.log('GHL appointment created', apptResp.status, 'id:', appointmentId, 'calendarId:', CALENDAR_ID);
    }
  } catch(e) {
    apptError = { status: 0, body: e.message };
    console.error('GHL appointment create failed:', e.message);
  }

  // Server-side Meta Conversions API — mirrors the client-side fbq('Schedule')
  // fired on /booked, using the same event id (schedule_<appointmentId>) so
  // Meta dedupes the two into one event instead of double-counting. Only
  // fires on a real appointment, and never blocks/fails the booking itself.
  if (appointmentId) {
    try {
      await sendMetaEvent({
        eventName: 'Schedule',
        eventId: 'schedule_' + appointmentId,
        eventSourceUrl: 'https://fixmy.energy/book',
        email, phone, firstName, lastName,
        clientIp: (event.headers['x-forwarded-for'] || '').split(',')[0].trim() || undefined,
        userAgent: event.headers['user-agent'],
        fbp, fbc,
      });
    } catch(e) { console.warn('meta-capi Schedule error:', e.message); }
  }

  // ── 3. Upsert Supabase ─────────────────────────────────────────────────────
  const supaHeaders = {
    'Content-Type':  'application/json',
    apikey:          SUPA_KEY,
    Authorization:   `Bearer ${SUPA_KEY}`,
  };

  // Format 2-hour customer arrival window
  const startDt      = new Date(startISO);
  const windowEndDt  = new Date(startDt.getTime() + (isVirtual ? 45 : 120) * 60 * 1000); // virtual = exact 45 min, no arrival window
  const fmtTime      = (d) => d.toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' });
  const arrivalWindow = `${fmtTime(startDt)} – ${fmtTime(windowEndDt)}`;

  let digits = (phone || '').replace(/[^0-9]/g, '');
  if (digits.length === 11 && digits[0] === '1') digits = digits.slice(1);

  // Check for existing Supabase record — callers that already know the row
  // (e.g. the portal's Black Box Dialer booking an existing lead) pass
  // customerId directly, skipping the email/access_code guess entirely so an
  // ambiguous match can't create a duplicate or patch the wrong customer.
  // ⚠️ Both fallback lookups below MUST stay ordered newest-first. A repeat
  // email/phone (a genuine returning customer, or — as found 2026-08-26 — a
  // reused test contact) can match several rows; an unordered `limit=1` lets
  // Postgres hand back an arbitrary one, which silently patches a stale old
  // lead with the new appointment instead of the one actually being booked
  // right now. Every caller that already knows its row passes `customerId`
  // and skips this entirely — this is only the fallback for a caller (like
  // the public /book page) that doesn't have an id yet.
  let existingId = customerId || null;
  if (!existingId && email) {
    const chk = await fetch(
      `${SUPA_URL}/rest/v1/customers?email=eq.${encodeURIComponent(email)}&select=id&order=created_at.desc&limit=1`,
      { headers: supaHeaders }
    ).catch(() => null);
    if (chk && chk.ok) { const rows = await chk.json(); if (rows?.length) existingId = rows[0].id; }
  }
  if (!existingId && digits) {
    const chk = await fetch(
      `${SUPA_URL}/rest/v1/customers?access_code=eq.${digits}&select=id&order=created_at.desc&limit=1`,
      { headers: supaHeaders }
    ).catch(() => null);
    if (chk && chk.ok) { const rows = await chk.json(); if (rows?.length) existingId = rows[0].id; }
  }

  try {
    if (existingId) {
      // A caller-supplied customerId means the caller already owns/manages that
      // row's pipeline state (step, lead_source, black_box) for its own context
      // (Dialer activation, an existing lead's editor, etc.) — only stamp the
      // appointment fields. The public /book.html flow (matched by email/phone
      // guess, customerId absent) keeps the original full activation patch.
      const patch = customerId
        ? { diagnostic_date: startISO, arrival_window: arrivalWindow }
        : { diagnostic_date: startISO, arrival_window: arrivalWindow, lead_source: 'inbound_web', step: 1, black_box: false };
      if (isVirtual) patch.eval_mode = 'virtual';
      if (firstName) patch.first_name = firstName;
      if (lastName)  patch.last_name  = lastName;
      // A re-booking always carries a real phone/email from the form — write
      // it whenever present so a lead whose contact info was ever blank (a
      // prior partial capture, a manual edit, a merge) gets it restored on
      // the next booking instead of staying permanently missing.
      if (phone) patch.phone = phone;
      if (email) patch.email = email;
      await fetch(`${SUPA_URL}/rest/v1/customers?id=eq.${existingId}`, {
        method:  'PATCH',
        headers: { ...supaHeaders, Prefer: 'return=representation' },
        body:    JSON.stringify(patch),
      });
    } else {
      const createdResp = await fetch(`${SUPA_URL}/rest/v1/customers`, {
        method:  'POST',
        headers: { ...supaHeaders, Prefer: 'return=representation' },
        body:    JSON.stringify({
          first_name:      firstName    || null,
          last_name:       lastName     || null,
          email:           email        || null,
          phone:           phone        || null,
          address:         address      || null,
          access_code:     digits       || null,
          diagnostic_date: startISO,
          arrival_window:  arrivalWindow,
          step:            1,
          rep_id:          'tech4', // auto-assign to Dennis while the team is small
          lead_category:   'fixmy',
          lead_source:     'inbound_web',
          lead_temp:       'warm',
          black_box:       false,
          notes:           JSON.stringify([{ ts: new Date().toISOString(), by: 'book.html', text: isVirtual ? 'Booked a Virtual Solar Evaluation (Google Meet) via /book page.' : 'Booked via /book page.' }]),
          eval_mode:       isVirtual ? 'virtual' : undefined,
        }),
      });
      try { const cj = await createdResp.json(); if (Array.isArray(cj) && cj[0] && cj[0].id) existingId = cj[0].id; } catch (e) {}
      // A lead for this person may have been created a moment ago by the same visit.
      if (existingId) { try { existingId = await require('./lib/lead-dedupe').mergeRecent(existingId); } catch (e) {} }
    }
  } catch(e) {
    console.warn('Supabase upsert failed:', e.message);
  }

  // Home match: add what Black Box already knows about this address (fill blanks only).
  try { if (typeof existingId !== 'undefined' && existingId) await require('./lib/home-match').enrich(existingId); } catch (e) {}
  if (!isVirtual) { try { if (typeof existingId !== 'undefined' && existingId) await require('./lib/virtual-check').check(existingId); } catch (e) {} }

  // Virtual: record the call as an appointment and send OUR confirmation (SMS + email with the Google Meet
  // link) -- not GHL's "technician arrives" template. Never blocks or fails the booking.
  let virtualNotice = null;
  if (isVirtual && appointmentId && existingId) {
    try {
      const meet = require('./lib/virtual-meet').meetFor({});
      const ar = await fetch(`${SUPA_URL}/rest/v1/appointments`, {
        method: 'POST', headers: { ...supaHeaders, Prefer: 'return=representation' },
        body: JSON.stringify({ customer_id: existingId, event_type: 'Virtual Solar Evaluation', starts_at: startDt.toISOString(), ends_at: apptEndISO, status: 'scheduled', created_by: customerId ? 'customer' : 'book_page', notes: meet ? 'meet=' + meet : null })
      });
      const arow = ((await ar.json().catch(() => [])) || [])[0];
      if (arow && arow.id) {
        const nr = await require('./appointment-notify').handler({ httpMethod: 'POST', body: JSON.stringify({ appointmentId: arow.id }) });
        try { virtualNotice = JSON.parse(nr.body); } catch (e) {}
      }
    } catch (e) { console.warn('virtual appointment/notify failed:', e.message); }
  }
  return {
    statusCode: 200,
    headers: cors,
    body: JSON.stringify({ ok: true, contactId, appointmentId, apptError, notifySuppressed: !shouldNotify, tagResult, virtual: isVirtual, virtualNotice }),
  };
};
