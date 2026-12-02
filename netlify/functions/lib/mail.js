// lib/mail.js — direct mail through Lob (2026-12-02, per Dennis). Built TEST-MODE FIRST.
//
// Key + mode live in app_config 'lob_api' (service-role only; Dennis sets it, never in chat or code):
//   { test_key:'test_...', live_key:'live_...', live_enabled:false, price_4x6:0.909, price_6x9:1.03, cooldown_days:60 }
// A real (printed + mailed, paid) send needs live_enabled:true AND a live_key AND the campaign approved in
// the portal. Otherwise every send uses the test key: Lob renders the card and returns a proof PDF, nothing prints.
//
// Audiences (built only from our own records):
//   blackbox  — Black Box leads (orphaned installers), not sold
//   sunrun    — Sunrun/Vivint layer leads, not sold
//   neighbors — any home we hold within N miles of a job installed or scheduled in the last/next 30 days
//   winback   — paid diagnostic customers with no battery/system yet
// Always excluded: DNC, Dead, archived, partial captures, already-mailed (live) within cooldown, duplicate
// address, no parseable US address. Prospecting audiences also exclude current customers.
// Cards carry the homeowner's name (skip-traced/real, else county-file owner, else "Current Resident");
// per Dennis 2026-12-02, accepting the SanGIS display-licence risk. Neighbor cards name only the city, never the customer.
// Every QR/URL carries utm_campaign=mail-<id8> so bookings tie back to the mailing.
const SUPA_URL = process.env.SUPABASE_URL || 'https://kbtobyoumvbcxfbugsid.supabase.co';
const SUPA_KEY = process.env.SUPA_SERVICE_KEY;
const sh = (extra) => Object.assign({ apikey: SUPA_KEY, Authorization: 'Bearer ' + SUPA_KEY, 'Content-Type': 'application/json' }, extra || {});
const AUDIENCES = {
  blackbox: 'Black Box leads (closed installer)',
  sunrun: 'Sunrun / Vivint layer',
  neighbors: 'Neighbors of recent installs',
  winback: 'Battery win-back (past diagnostic customers)',
  battery_neighbors: 'Neighbors of a battery install'
};
// Strict SDCP member ZIPs (copy of portal.html SDCP_ZIPS; boundary-straddling ZIPs deliberately excluded).
const SDCP_ZIPS = new Set('92037,92101,92102,92103,92104,92105,92106,92107,92108,92109,92110,92111,92113,92114,92115,92116,92117,92118,92119,92120,92121,92122,92123,92124,92126,92127,92128,92129,92130,92131,92132,92134,92135,92136,92139,92140,92145,92147,92154,92161,92173,91910,91911,91912,91913,91914,91915,92007,92024,91932,91941,91942,91943,91944,91950,91901,91902,91905,91906,91916,91917,91931,91934,91935,91948,91962,91963,91977,91978,91980,92003,92004,92028,92036,92040,92059,92060,92061,92065,92066,92070,92082,92086'.split(','));
// ---------- local details by address (per Dennis 2026-12-02: "a formula, based on campaign and automated on address") ----------
// ONE table. First region whose test matches the address wins. Each region gives the incentive line, the evening-power
// line and the fine print the battery cards print. Only figures Dennis has confirmed carry a dollar amount:
//   SDCP up to $6,750 = two Powerwall 3s at the standard ~$250/kWh (2 x $3,375), strict SDCP ZIPs only.
//   Utah: Rocky Mountain Power Wattsmart battery incentive, up to $2,000.
// Everywhere else says "where available" with no number. To change an amount or add a region without a code change,
// put a partial override in app_config 'mail_regions' ({"ut":{"incentive":"..."}}); see regionFor().
// LTO line (same everywhere): up to $5,060 = ~23% lease-to-own discount on a typical battery.
const CA_PEAK = 'Use stored solar 4–9 pm instead of buying power at the day\'s highest price';
const REGIONS = [
  { id: 'sdcp', label: 'San Diego Community Power', test: (z) => SDCP_ZIPS.has(z),
    incentive: '<b>Up to $6,750</b> in San Diego Community Power battery incentives, if you qualify', peak: CA_PEAK,
    fine: 'SDCP amounts are set by SDCP, can change and need approval; $6,750 = two Powerwall 3s at the standard rate.' },
  { id: 'ca_sdge', label: 'SDG&E area', test: (z) => /^9(19|2[01])\d\d$/.test(z),
    incentive: 'California battery incentives, where you qualify', peak: CA_PEAK, fine: 'Incentives vary by area and need approval.' },
  { id: 'ca', label: 'California', test: (z, st) => st === 'CA' || /^9[0-5]\d\d\d$|^96[01]\d\d$/.test(z),
    incentive: 'California battery incentives, where you qualify', peak: CA_PEAK, fine: 'Incentives vary by utility and need approval.' },
  { id: 'ut', label: 'Utah (Rocky Mountain Power)', test: (z, st) => st === 'UT' || /^84\d\d\d$/.test(z),
    incentive: '<b>Up to $2,000</b> in Rocky Mountain Power Wattsmart battery incentives, if you qualify',
    peak: 'Use your own stored solar at night instead of sending it to the grid for a low credit',
    fine: 'Wattsmart incentives are set by Rocky Mountain Power, can change and need program approval.' },
  { id: 'nv', label: 'Nevada', test: (z, st) => st === 'NV' || /^89\d\d\d$/.test(z),
    incentive: 'Local battery incentives, where available', peak: 'Use stored solar in the evening instead of buying it back from the grid', fine: 'Incentives vary by area and need approval.' },
  { id: 'other', label: 'Other area', test: () => true,
    incentive: 'Local battery incentives, where available', peak: 'Use stored solar in the evening instead of buying it back from the grid', fine: 'Incentives vary by area and need approval.' }
];
const LTO_FINE = 'Lease-to-own savings depend on system price and approval.';
function regionFor(zip, state, overrides) {
  const z = String(zip || '').slice(0, 5), st = String(state || '').toUpperCase();
  const r = REGIONS.find(x => x.test(z, st)) || REGIONS[REGIONS.length - 1];
  const o = (overrides && overrides[r.id]) || {};
  return Object.assign({}, r, o, { test: undefined });
}
// Merge fields a card needs from the address. Every campaign prints the local incentive + LTO lines.
const LOCAL_AUDIENCES = ['blackbox', 'neighbors', 'battery_neighbors', 'sunrun', 'winback']; // all cards (per Dennis 2026-12-02)
function localMerge(audience, to, overrides) {
  if (LOCAL_AUDIENCES.indexOf(audience) < 0) return {};
  const r = regionFor(to && to.address_zip, to && to.address_state, overrides);
  return { sdcp_line: r.incentive, peak_line: r.peak, fine_line: (r.fine ? r.fine + ' ' : '') + LTO_FINE };
}
async function regionOverrides() {
  try { const rows = await rest('app_config?key=eq.mail_regions&select=value'); return (rows[0] && rows[0].value) || {}; } catch (e) { return {}; }
}
// Back-compat wrappers
const sdcpLine = (zip, state) => regionFor(zip, state).incentive;
const fineLine = (zip, state) => { const r = regionFor(zip, state); return (r.fine ? r.fine + ' ' : '') + LTO_FINE; };
const NUM_FINE = '{{fine_line}}';
const PHONE = '(619) 777-6527';

async function rest(path, opts) {
  const r = await fetch(SUPA_URL + '/rest/v1/' + path, Object.assign({ headers: sh() }, opts || {}));
  const t = await r.text();
  if (!r.ok) throw new Error(path.split('?')[0] + ' HTTP ' + r.status + ' ' + t.slice(0, 300));
  return t ? JSON.parse(t) : null;
}
async function pageAll(path, max) {
  const out = []; const step = 1000;
  for (let off = 0; off < (max || 40000); off += step) {
    const rows = await rest(path + (path.indexOf('?') > -1 ? '&' : '?') + 'order=id.asc&limit=' + step + '&offset=' + off);
    rows.forEach(r => out.push(r));
    if (rows.length < step) break;
  }
  return out;
}
async function settings() {
  const rows = await rest('app_config?key=eq.lob_api&select=value');
  return (rows[0] && rows[0].value) || {};
}
function publicSettings(s) {
  return {
    test_ready: /^test_/.test(s.test_key || ''), live_ready: /^live_/.test(s.live_key || ''),
    live_enabled: !!s.live_enabled && /^live_/.test(s.live_key || ''),
    price_4x6: Number(s.price_4x6) || 0.909, price_6x9: Number(s.price_6x9) || 1.03,
    cooldown_days: Number(s.cooldown_days) || 60
  };
}

// "123 MAIN ST, SAN DIEGO, CA 92101" / "…, CA, 92101" / "…, CA 92101-1234, USA"
function parseAddress(raw) {
  if (!raw) return null;
  let parts = String(raw).replace(/,\s*(USA|United States)\s*$/i, '').split(',').map(s => s.trim()).filter(Boolean);
  if (parts.length < 3) return null;
  let st, zip;
  const last = parts[parts.length - 1];
  let m = last.match(/^([A-Za-z]{2})\s+(\d{5})(?:-\d{4})?(?:\.0)?$/);
  if (m) { st = m[1]; zip = m[2]; parts = parts.slice(0, -1); }
  else if (/^\d{5}(?:-\d{4})?(?:\.0)?$/.test(last) && /^[A-Za-z]{2}$/.test(parts[parts.length - 2])) {
    zip = last.slice(0, 5); st = parts[parts.length - 2]; parts = parts.slice(0, -2);
  } else return null;
  if (parts.length < 2) return null;
  const city = parts[parts.length - 1];
  const line1 = parts.slice(0, -1).join(', ');
  if (!/^\d/.test(line1) || city.length < 2) return null;
  return { address_line1: line1.slice(0, 64), address_city: city.slice(0, 200), address_state: st.toUpperCase(), address_zip: zip };
}
const addrKey = a => (a.address_line1 + '|' + a.address_zip).toUpperCase().replace(/[^A-Z0-9|]/g, '');
// Short opt-out code printed on each card (no 0/O/1/I so it's easy to type).
function newCode() { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let c = ''; for (let i = 0; i < 6; i++) c += A[require('crypto').randomInt(A.length)]; return c; }
const titleCase = s => String(s || '').toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
function miles(a, b, c, d) {
  const R = 3958.8, r = x => x * Math.PI / 180;
  const dLat = r(c - a), dLng = r(d - b);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function firstInstaller(s) {
  const v = String(s || '').split(/·|\||;|\//)[0].trim();
  return v && v.length <= 40 ? v.replace(/\b(Inc|LLC|Corporation|Corp)\.?$/i, '').trim() : '';
}


// Name for the card (per Dennis 2026-12-02: use names, incl. county-file owners).
// 1) real/skip-traced first+last  2) county owner "SURNAME FIRST & FIRST2 [TRUST…]" -> "First Surname" or
// "Surname Household" for trusts  3) companies/unknown -> "Current Resident".
const COMPANY = /\b(LLC|L L C|INC|CORP|CORPORATION|COMPANY|CO|LP|LTD|PARTNERS|PROPERTIES|INVESTMENTS|HOLDINGS|MANAGEMENT|ENTERPRISES|REALTY|ASSOCIATES|GROUP|DEVELOPMENT|VENTURES|CAPITAL|BANK|CHURCH|CITY OF|COUNTY|ASSOCIATION|APARTMENTS)\b/i;
function cardName(c) {
  const fn = String(c.first_name || '').trim(), ln = String(c.last_name || '').trim();
  if (fn && ln) return titleCase(fn + ' ' + ln);
  const raw = String(c.title_owner || '').replace(/\s+\d{1,2}-\d{1,2}-(\d{2,4})?\s*$/, '').replace(/\s+(TRS?|TRUSTEES?)\s*$/i, '').trim();
  if (!raw || COMPANY.test(raw)) return 'Current Resident';
  const isTrust = /\b(TRUST|REVOCABLE|LIVING|FAMILY)\b/i.test(raw);
  const toks = raw.replace(/&/g, ' & ').split(/\s+/).filter(Boolean);
  const surname = titleCase(toks[0] || '');
  if (!surname || surname.length < 2) return 'Current Resident';
  if (isTrust) {
    const first = toks[1] && !/^(&|TRUST|REVOCABLE|LIVING|FAMILY|THE)$/i.test(toks[1]) && toks[1].length > 1 ? titleCase(toks[1]) : '';
    return first ? first + ' ' + surname : surname + ' Household';
  }
  const first = toks[1] && toks[1] !== '&' && toks[1].length > 1 ? titleCase(toks[1]) : '';
  return first ? first + ' ' + surname : surname + ' Household';
}

const SEL = 'id,mail_optout,first_name,last_name,title_owner,address,lat,lng,lead_source,black_box,sold_type,dnc,disposition_exit,archived,partial_capture,original_installer,install_year,install_date,install_completed_at,step,solar_status';

// Returns { pieces:[{customer_id,to_address,merge}], excluded:{reason:n}, total }
async function buildAudience(audience, params, s) {
  params = params || {};
  const ex = {}; const bump = k => { ex[k] = (ex[k] || 0) + 1; };
  const regOv = await regionOverrides();
  const radius = Math.min(Math.max(Number(params.radius_miles) || 0.5, 0.1), 3);
  const maxPieces = Math.min(Math.max(Number(params.max_pieces) || 500, 1), 6000);
  let rows;
  if (audience === 'blackbox') rows = await pageAll('customers?select=' + SEL + '&or=(black_box.eq.true,lead_source.eq.orphaned_list)&lead_source=neq.sunrun_layer');
  else if (audience === 'sunrun') rows = await pageAll('customers?select=' + SEL + '&lead_source=eq.sunrun_layer');
  else if (audience === 'winback') rows = await pageAll('customers?select=' + SEL + '&sold_type=eq.diagnostic');
  else if (audience === 'neighbors' || audience === 'battery_neighbors') rows = await pageAll('customers?select=' + SEL + '&lat=not.is.null&lng=not.is.null');
  else throw new Error('unknown audience');

  const paid = new Set();
  (await pageAll('payments?select=id,customer_id&category=eq.revenue')).forEach(p => p.customer_id && paid.add(p.customer_id));
  const recent = new Set();
  const since = new Date(Date.now() - (s.cooldown_days || 60) * 864e5).toISOString();
  (await pageAll('mail_pieces?select=id,customer_id&status=eq.sent&mode=eq.live&sent_at=gte.' + since)).forEach(p => p.customer_id && recent.add(p.customer_id));

  const optAddr = new Set();
  (await pageAll('mail_optouts?select=addr_key')).forEach(o => optAddr.add(o.addr_key));
  let anchors = [];
  const nearby = audience === 'neighbors' || audience === 'battery_neighbors';
  if (nearby) {
    const now = Date.now(), win = 30 * 864e5;
    anchors = rows.filter(c => {
      if (!c.sold_type || c.archived || !c.lat || !c.lng) return false;
      if (audience === 'battery_neighbors' && c.sold_type !== 'battery_retrofit') return false;
      const d1 = c.install_date ? Date.parse(c.install_date) : NaN;
      const d2 = c.install_completed_at ? Date.parse(c.install_completed_at) : NaN;
      return (!isNaN(d1) && Math.abs(d1 - now) <= win) || (!isNaN(d2) && now - d2 <= win);
    });
  }
  const anchorIds = new Set(anchors.map(a => a.id));
  const seen = new Set(); const pieces = [];
  for (const c of rows) {
    if (anchorIds.has(c.id)) { bump('the install itself'); continue; }
    if (c.archived) { bump('archived'); continue; }
    if (c.dnc) { bump('do not contact'); continue; }
    if (c.disposition_exit === 'dead') { bump('dead'); continue; }
    if (c.partial_capture) { bump('partial capture'); continue; }
    if (audience !== 'winback' && (c.sold_type || paid.has(c.id))) { bump('already a customer'); continue; }
    if (audience === 'winback' && (c.sold_type !== 'diagnostic')) { bump('not a diagnostic customer'); continue; }
    if (c.mail_optout) { bump('asked for no mail'); continue; }
    if (recent.has(c.id)) { bump('mailed recently'); continue; }
    let near = null;
    if (nearby) {
      let best = Infinity;
      for (const a of anchors) { const d = miles(c.lat, c.lng, a.lat, a.lng); if (d < best) { best = d; near = a; } }
      if (best > radius) { bump('not near an install'); continue; }
    }
    const to = parseAddress(c.address);
    if (!to) { bump('address not mailable'); continue; }
    const k = addrKey(to); if (seen.has(k)) { bump('duplicate address'); continue; }
    if (optAddr.has(k)) { bump('asked for no mail'); continue; }
    seen.add(k);
    const merge = { city: titleCase(to.address_city) };
    if (audience === 'blackbox') {
      const ins = firstInstaller(c.original_installer);
      merge.installer_line = ins ? ('Was your system installed by ' + titleCase(ins).replace(/\bSunpower\b/, 'SunPower') + (c.install_year ? ' in ' + c.install_year : '') + '? If they no longer service it, we do.') : 'Many solar installers have closed and left homeowners with no one to call.';
    }
    if (nearby) merge.near_city = titleCase((parseAddress(near.address) || to).address_city);
    Object.assign(merge, localMerge(audience, to, regOv));
    const name = cardName(c);
    merge.name_suffix = (audience === 'winback' && c.first_name) ? ', ' + titleCase(c.first_name) : '';
    to.name = name.slice(0, 40);
    pieces.push({ customer_id: c.id, to_address: to, merge });
    if (pieces.length >= maxPieces) { bump('over the piece limit (' + maxPieces + ')'); break; }
  }
  if (nearby) ex['installs used as anchors'] = anchors.length;
  return { pieces, excluded: ex, total: rows.length };
}

// ---------- card artwork (Lob HTML, merge variables in {{ }}) ----------
const COPY = {
  blackbox: { head: 'Is anyone still looking after your solar?', sub: '{{installer_line}}', back: 'We fix solar from any installer, including companies that have closed: inverters, error codes, warranty claims. Free solar evaluation. Thinking about a battery?<ul style="margin:.04in 0 0 .14in;padding:0"><li>{{sdcp_line}}</li><li><b>Up to $5,060 off</b> with lease-to-own</li></ul><div style="font-size:6.5pt;color:#666;margin-top:.04in">' + NUM_FINE + '</div>' },
  sunrun: { head: 'Have a Sunrun or Vivint system?', sub: 'Still paying for power in the evening?', back: 'Ask us how a home battery fits with the solar you already have, any installer, starting with a free evaluation:<ul style="margin:.04in 0 0 .14in;padding:0"><li>{{sdcp_line}}</li><li><b>Up to $5,060 off</b> with lease-to-own</li><li>{{peak_line}}</li></ul><div style="font-size:6.5pt;color:#666;margin-top:.04in">' + NUM_FINE + '</div>' },
  neighbors: { head: 'We\'re working on a solar system in {{near_city}}', sub: 'While we\'re in the neighborhood, we\'d be glad to check yours.', back: 'Free solar evaluation for neighbors, any installer: is your system making the power it should? Repairs, warranty claims and battery add-ons.<ul style="margin:.04in 0 0 .14in;padding:0"><li>{{sdcp_line}}</li><li><b>Up to $5,060 off</b> with lease-to-own</li></ul><div style="font-size:6.5pt;color:#666;margin-top:.04in">' + NUM_FINE + '</div>' },
  battery_neighbors: { head: 'Your neighbor in {{near_city}} just added a home battery', sub: 'Here\'s why more homes near you are adding one.', back: '<ul style="margin:0 0 0 .14in;padding:0">' +
    '<li>Keep the lights on in outages</li>' +
    '<li>{{peak_line}}</li>' +
    '<li>Get paid to share power in grid emergencies (virtual power plants)</li>' +
    '<li>{{sdcp_line}}</li>' +
    '<li><b>Up to $5,060 off</b> with lease-to-own</li></ul>' +
    '<div style="font-size:6.5pt;color:#666;margin-top:.04in">' + NUM_FINE + '</div>' },
  winback: { head: 'Ready for backup power{{name_suffix}}?', sub: 'You trusted us with your solar check-up.', back: 'A home battery keeps the lights on in an outage and works with your solar:<ul style="margin:.04in 0 0 .14in;padding:0"><li>{{sdcp_line}}</li><li><b>Up to $5,060 off</b> with lease-to-own</li><li>{{peak_line}}</li><li>Get paid to share power in grid emergencies</li></ul><div style="font-size:6.5pt;color:#666;margin-top:.04in">' + NUM_FINE + '</div>' }
};
function bookUrl(campaignId) {
  return 'https://fixmy.energy/book?utm_source=directmail&utm_medium=postcard&utm_campaign=mail-' + String(campaignId).slice(0, 8);
}
// Photo of the home (per Dennis 2026-12-02): Google Street View when Google has outdoor imagery there,
// otherwise a satellite image of the roof. Same public Maps key portal.html already ships.
const MAPS_KEY = process.env.GOOGLE_MAPS_KEY || 'AIzaSyBedpPe3461c1mYiD8yxjDMkYvrJ4MQQpc';
async function houseImage(to) {
  if (!to || !to.address_line1) return null;
  const loc = encodeURIComponent(to.address_line1 + ', ' + to.address_city + ', ' + to.address_state + ' ' + to.address_zip);
  try {
    const m = await (await fetch('https://maps.googleapis.com/maps/api/streetview/metadata?source=outdoor&location=' + loc + '&key=' + MAPS_KEY)).json();
    if (m && m.status === 'OK') return { kind: 'street', url: 'https://maps.googleapis.com/maps/api/streetview?size=640x520&fov=70&source=outdoor&location=' + loc + '&key=' + MAPS_KEY };
  } catch (e) {}
  return { kind: 'roof', url: 'https://maps.googleapis.com/maps/api/staticmap?center=' + loc + '&zoom=20&size=640x520&scale=2&maptype=satellite&markers=color:red%7C' + loc + '&key=' + MAPS_KEY };
}
function frontHtml(aud, img) {
  const c = COPY[aud];
  const photo = img ? '<div class="ph"><img src="' + img.url + '"><div class="cap">' + (img.kind === 'street' ? 'Your home' : 'Your roof') + ' · Imagery ©Google</div></div>' : '';
  return '<html><head><meta charset="UTF-8"><link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700&family=Inter:wght@400;600&display=swap" rel="stylesheet"><style>' +
    '*{margin:0;padding:0;box-sizing:border-box}body{width:6.25in;height:4.25in;background:#1B1B1B;color:#fff;font-family:Inter,Arial,sans-serif;position:relative}' +
    '.safe{position:absolute;top:.3in;left:.35in;right:.35in;bottom:.3in}' +
    '.logo{height:.55in}.txt{width:' + (img ? '3.05in' : '5.3in') + '}.h{font-family:"Playfair Display",Georgia,serif;font-size:' + (img ? '21pt' : '27pt') + ';line-height:1.12;margin-top:.3in}' +
    '.s{font-size:' + (img ? '10.5pt' : '12pt') + ';color:#d9d9d9;margin-top:.16in;line-height:1.35}' +
    '.ph{position:absolute;top:0;right:0;width:2.25in}.ph img{width:2.25in;height:2.6in;object-fit:cover;border-radius:.12in;border:2px solid #8DC63F;display:block}' +
    '.cap{font-size:7pt;color:#bbb;margin-top:.05in;text-align:center}' +
    '.bar{position:absolute;bottom:0;left:0;right:0;height:.12in;background:#8DC63F}.pill{position:absolute;bottom:.05in;left:0;font-size:10pt;font-weight:600}.pill b{color:#8DC63F}' +
    '</style></head><body><div class="safe"><div class="txt"><img class="logo" src="https://fixmy.energy/assets/brand/logo-light-transparent-hd.png" onerror="this.style.display=\'none\'">' +
    '<div class="h">' + c.head + '</div><div class="s">' + c.sub + '</div></div>' + photo + '<div class="pill">Free solar check · <b>fixmy.energy</b></div></div><div class="bar"></div></body></html>';
}
// One code per card, two jobs (per Dennis 2026-12-02): priority booking at fixmy.energy/c/<code> (QR carries it
// too; /c/<code> redirects to /book with utm_content=<code>, so each booking ties to the exact home) and the
// do-not-mail opt-out at fixmy.energy/nomail. "Use by" = 30 days after the card is sent. Priority = booked within
// 48 hours (true today); nothing else is promised.
function useByLabel(d) { return new Date(d.getTime() + 30 * 864e5).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Los_Angeles' }); }
function backHtml(aud, campaignId, code, sentAt) {
  const c = COPY[aud]; code = code || 'XXXXXX';
  const url = 'https://fixmy.energy/c/' + code;
  const qr = 'https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=0&data=' + encodeURIComponent(url);
  const useBy = useByLabel(sentAt || new Date());
  // Lob keeps the lower-right ~3.3in x 2.4in (0.275in from right, 0.25in from bottom) for the address + postage,
  // so the message runs full width across the top and the booking box stays in the lower-left 2.3in.
  return '<html><head><meta charset="UTF-8"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap" rel="stylesheet"><style>' +
    '*{margin:0;padding:0;box-sizing:border-box}body{width:6.25in;height:4.25in;background:#F3ECE2;color:#1B1B1B;font-family:Inter,Arial,sans-serif;position:relative}' +
    '.top{position:absolute;top:.26in;left:.3in;right:.3in;height:1.34in;font-size:9.5pt;line-height:1.36;overflow:hidden}.top ul{columns:2;column-gap:.25in}.top li{break-inside:avoid;margin-bottom:.03in}' +
    '.l{position:absolute;left:.3in;bottom:.25in;width:2.3in}' +
    '.code{background:#1B1B1B;color:#fff;border-radius:.08in;padding:.06in .1in;margin-bottom:.07in}.code .t{font-size:6.5pt;letter-spacing:.08em;text-transform:uppercase;color:#8DC63F;font-weight:700}' +
    '.code .v{font-size:17pt;font-weight:800;letter-spacing:.12em;line-height:1.1}.code .d{font-size:6.5pt;color:#ccc}' +
    '.row{display:flex;gap:.09in;align-items:center}.qr{width:.75in;height:.75in;flex:none}.u{font-size:7.5pt;line-height:1.3}.u b{font-size:8.5pt}' +
    '.f{font-size:6pt;color:#555;margin-top:.06in;line-height:1.3}' +
    '</style></head><body><div class="top">' + c.back + '</div><div class="l">' +
    '<div class="code"><div class="t">Your priority code</div><div class="v">' + code + '</div><div class="d">Booked within 48 hours · use by ' + useBy + '</div></div>' +
    '<div class="row"><img class="qr" src="' + qr + '"><div class="u">Scan, or go to<br><b>fixmy.energy/c/' + code + '</b><br>or call <b>' + PHONE + '</b></div></div>' +
    '<div class="f">No more mail? Enter the same code at fixmy.energy/nomail</div></div></body></html>';
}

async function ensureCode(piece) {
  if (piece.code) return piece.code;
  for (let i = 0; i < 5; i++) {
    const code = newCode();
    try { await rest('mail_pieces?id=eq.' + piece.id, { method: 'PATCH', headers: sh({ Prefer: 'return=minimal' }), body: JSON.stringify({ code }) }); piece.code = code; return code; }
    catch (e) { if (!/duplicate|23505|409/.test(String(e.message))) throw e; }
  }
  throw new Error('could not make an opt-out code');
}
async function lobPost(key, piece, camp) {
  await ensureCode(piece);
  const body = {
    description: (camp.name || 'mail').slice(0, 255),
    to: piece.to_address, size: camp.size || '4x6', use_type: 'marketing',
    front: frontHtml(camp.audience, await houseImage(piece.to_address)), back: backHtml(camp.audience, camp.id, piece.code, new Date()),
    merge_variables: Object.assign({}, piece.merge || {}),
    metadata: { campaign: String(camp.id).slice(0, 36), piece: String(piece.id).slice(0, 36) }
  };
  const r = await fetch('https://api.lob.com/v1/postcards', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(key + ':').toString('base64'), 'Content-Type': 'application/json', 'Idempotency-Key': String(piece.id) },
    body: JSON.stringify(body)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Lob HTTP ' + r.status + ': ' + String((j.error && j.error.message) || JSON.stringify(j)).slice(0, 400));
  return j;
}

// Sends pending pieces of one campaign. opts.limit = max pieces (proofs use 3). Returns {sent,failed,mode,urls}.
async function sendCampaign(campaignId, opts) {
  opts = opts || {};
  const s = await settings(); const pub = publicSettings(s);
  const camp = (await rest('mail_campaigns?id=eq.' + campaignId + '&select=*'))[0];
  if (!camp) throw new Error('campaign not found');
  const live = !opts.proof && !!camp.approved_at && camp.params && camp.params.live === true &&
    (pub.live_enabled || (opts.forceLive === true && camp.params.sample === true && camp.piece_count === 1 && pub.live_ready));
  const key = live ? s.live_key : s.test_key;
  if (!key) throw new Error(live ? 'no live Lob key' : 'no test Lob key in app_config lob_api');
  const mode = live ? 'live' : 'test';
  let q = 'mail_pieces?campaign_id=eq.' + campaignId + '&select=*&order=created_at.asc&limit=' + (opts.limit || 6000);
  q += opts.proof ? '' : '&status=eq.pending';
  const pieces = await rest(q);
  if (live) {
    const cap = Number(camp.params.max_cost) || 0;
    const cost = pieces.length * (camp.size === '6x9' ? pub.price_6x9 : pub.price_4x6);
    if (cap && cost > cap) throw new Error('over the budget cap ($' + cap + ')');
  }
  let sent = 0, failed = 0; const urls = []; const t0 = Date.now();
  for (let i = 0; i < pieces.length; i += 4) {
    if (opts.deadlineMs && Date.now() - t0 > opts.deadlineMs) break;
    await Promise.all(pieces.slice(i, i + 4).map(async p => {
      try {
        const res = await lobPost(key, p, camp);
        if (opts.proof) urls.push({ to: p.to_address.address_city, url: res.url || null, id: res.id });
        else { sent++; await rest('mail_pieces?id=eq.' + p.id, { method: 'PATCH', headers: sh({ Prefer: 'return=minimal' }), body: JSON.stringify({ status: 'sent', mode, lob_id: res.id, lob_url: res.url || null, sent_at: new Date().toISOString(), error: null }) }); }
      } catch (e) {
        failed++;
        if (opts.proof) urls.push({ to: p.to_address.address_city, error: String(e.message || e) });
        else await rest('mail_pieces?id=eq.' + p.id, { method: 'PATCH', headers: sh({ Prefer: 'return=minimal' }), body: JSON.stringify({ status: 'failed', mode, error: String(e.message || e).slice(0, 500) }) });
      }
    }));
  }
  if (!opts.proof) {
    const left = (await rest('mail_pieces?campaign_id=eq.' + campaignId + '&status=eq.pending&select=id&limit=1')).length;
    await rest('mail_campaigns?id=eq.' + campaignId, { method: 'PATCH', headers: sh({ Prefer: 'return=minimal' }), body: JSON.stringify({ status: left ? 'sending' : 'sent', mode, sent_at: new Date().toISOString(), results: Object.assign({}, camp.results || {}, { last_run: { at: new Date().toISOString(), sent, failed, mode } }) }) });
  }
  return { sent, failed, mode, urls };
}

module.exports = { REGIONS, regionFor, localMerge, regionOverrides, fineLine, useByLabel, addrKey, sdcpLine, houseImage, AUDIENCES, settings, publicSettings, buildAudience, sendCampaign, parseAddress, bookUrl, frontHtml, backHtml, rest, sh, pageAll };
