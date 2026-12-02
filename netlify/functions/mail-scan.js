// Postcard QR / short link: fixmy.energy/c/ABC123 (netlify.toml 200-rewrite to here).
// Always forwards the visitor to /book with the card's code as utm_content (same as the old plain redirect).
// On the FIRST scan of a real card it also: stamps mail_pieces.scanned_at, adds a note on the lead,
// files a S.U.N. item (agent_reports, agent 'mail'), and texts Dennis a link that opens that lead in the portal.
// Later scans only bump scan_count. Link-preview bots and HEAD requests are ignored.
const M = require('./lib/mail');
const notify = require('./lib/notify');
const ALERT_TO = 'tech4'; // Dennis, for now (per Dennis 2026-12-02)

function dest(code) {
  return 'https://fixmy.energy/book?utm_source=directmail&utm_medium=postcard&utm_campaign=mailer' + (code ? '&utm_content=' + code : '');
}
const BOT = /bot|crawl|spider|preview|facebookexternalhit|slackbot|whatsapp|telegram|discord|skype|curl|wget|python|headless|lighthouse/i;

async function recordScan(code, event) {
  const piece = (await M.rest('mail_pieces?code=eq.' + code + '&select=id,customer_id,campaign_id,to_address,mode,scanned_at,scan_count&limit=1'))[0];
  if (!piece) return { skipped: 'unknown_code' };
  const now = new Date().toISOString();
  if (piece.scanned_at) {
    await M.rest('mail_pieces?id=eq.' + piece.id, { method: 'PATCH', headers: M.sh({ Prefer: 'return=minimal' }), body: JSON.stringify({ scan_count: (piece.scan_count || 1) + 1, last_scanned_at: now }) });
    return { skipped: 'repeat' };
  }
  // Claim the first scan (conditional on scanned_at still null) so two quick scans can't alert twice.
  const claimed = await M.rest('mail_pieces?id=eq.' + piece.id + '&scanned_at=is.null', { method: 'PATCH', headers: M.sh({ Prefer: 'return=representation' }), body: JSON.stringify({ scanned_at: now, last_scanned_at: now, scan_count: 1 }) });
  if (!claimed || !claimed.length) return { skipped: 'race' };

  let camp = null; try { camp = (await M.rest('mail_campaigns?id=eq.' + piece.campaign_id + '&select=name,audience&limit=1'))[0]; } catch (e) {}
  const audLbl = (camp && (M.AUDIENCES[camp.audience] || camp.audience)) || 'mailer';
  const a = piece.to_address || {};
  const addr = [a.address_line1, a.address_city].filter(Boolean).join(', ');
  let cust = null;
  if (piece.customer_id) { try { cust = (await M.rest('customers?id=eq.' + piece.customer_id + '&select=id,first_name,last_name,notes,black_box,lead_source,sold_type&limit=1'))[0]; } catch (e) {} }
  const name = cust ? ([cust.first_name, cust.last_name].filter(Boolean).join(' ') || a.name || 'Homeowner') : (a.name || 'Someone');
  const isSample = piece.mode !== 'live';
  const where = cust ? (cust.black_box || cust.lead_source === 'orphaned_list' ? 'Black Box' : 'Portal') : null;
  const link = cust ? 'https://fixmy.energy/portal?openlead=' + cust.id : 'https://fixmy.energy/portal';

  // Note on the lead
  if (cust) {
    let notes = []; try { notes = JSON.parse(cust.notes || '[]'); if (!Array.isArray(notes)) notes = []; } catch (e) { notes = cust.notes ? [{ ts: null, by: 'Legacy', text: cust.notes }] : []; }
    notes.push({ ts: now, by: '📬 Mailer', text: 'Scanned their postcard (' + audLbl + ', code ' + code + ') and went to the booking page. Call them if they don\'t book.' });
    try { await M.rest('customers?id=eq.' + cust.id, { method: 'PATCH', headers: M.sh({ Prefer: 'return=minimal' }), body: JSON.stringify({ notes: JSON.stringify(notes) }) }); } catch (e) {}
  }
  // S.U.N. item
  try {
    await M.rest('agent_reports', { method: 'POST', headers: M.sh({ Prefer: 'return=minimal' }), body: JSON.stringify({
      agent: 'mail', priority: 'high', title: 'Mailer scanned: ' + name + (addr ? ' (' + addr + ')' : ''),
      body: name + ' scanned their ' + audLbl + ' postcard (code ' + code + ')' + (isSample ? ' [test/sample card]' : '') + '. They were sent to the booking page. Call them if they don\'t book.',
      action_url: link, reviewed: false,
    }) });
  } catch (e) { console.warn('[mail-scan] report', e.message); }
  // Text Dennis
  let sms = { ok: false, reason: 'no_phone' };
  try {
    const tm = (await M.rest('team_members?id=eq.' + ALERT_TO + '&select=name,phone&limit=1'))[0];
    if (tm && tm.phone) {
      const msg = '📬 ' + name + (addr ? ', ' + addr : '') + ' just scanned their ' + audLbl + ' postcard' + (isSample ? ' (sample card)' : '') + '. ' + (where ? 'Open in ' + where + ': ' : 'Open: ') + link;
      sms = await notify.sendSms({ phone: tm.phone, first_name: tm.name }, msg);
    }
  } catch (e) { sms = { ok: false, reason: e.message }; }
  return { ok: true, sms };
}

exports.handler = async function (event) {
  const raw = (event.queryStringParameters || {}).code || String(event.path || '').split('/').pop() || '';
  const code = String(raw).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  const valid = /^[A-Z0-9]{6}$/.test(code);
  const ua = String((event.headers || {})['user-agent'] || '');
  if (valid && event.httpMethod === 'GET' && !BOT.test(ua)) {
    try {
      // Don't make the homeowner wait long on our bookkeeping.
      await Promise.race([recordScan(code, event), new Promise(r => setTimeout(r, 6000))]);
    } catch (e) { console.warn('[mail-scan]', e.message); }
  }
  return { statusCode: 302, headers: { Location: dest(valid ? code : ''), 'Cache-Control': 'no-store' }, body: '' };
};
