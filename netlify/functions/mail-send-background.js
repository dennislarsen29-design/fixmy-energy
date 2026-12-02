// Background sender for a direct-mail campaign (15-min budget). Only sends pieces of a campaign that was approved in
// the portal (mail-api 'send'); live vs test is decided inside lib/mail.js sendCampaign from the campaign + settings.
const M = require('./lib/mail');
exports.handler = async function (event) {
  let b = {}; try { b = JSON.parse(event.body || '{}'); } catch (e) { return { statusCode: 400 }; }
  if (!b.campaign_id) return { statusCode: 400 };
  try {
    const camp = (await M.rest('mail_campaigns?id=eq.' + encodeURIComponent(b.campaign_id) + '&select=id,status,approved_at'))[0];
    if (!camp || camp.status !== 'sending' || !camp.approved_at) return { statusCode: 200, body: 'not approved' };
    const r = await M.sendCampaign(camp.id, { deadlineMs: 13 * 60 * 1000 });
    console.log('[mail-send]', camp.id, JSON.stringify(r));
  } catch (e) { console.error('[mail-send] failed', e.message); }
  return { statusCode: 200, body: 'ok' };
};
