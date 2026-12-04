// Direct mail (Lob) admin API — Agents tab → 📬 Direct Mail. Origin-allowlisted like other internal functions.
// Nothing prints unless app_config lob_api.live_enabled is true, a live key is set, and the campaign was approved
// with "live" ticked. Otherwise every send uses Lob's test key (renders a proof, prints nothing, costs nothing).
const M = require('./lib/mail');
const OK = ['https://fixmy.energy', 'https://www.fixmy.energy'];

exports.handler = async function (event) {
  const origin = (event.headers || {}).origin || '';
  const cors = { 'Access-Control-Allow-Origin': OK.indexOf(origin) > -1 ? origin : OK[0], 'Access-Control-Allow-Headers': 'Content-Type', 'Content-Type': 'application/json' };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  const J = (c, o) => ({ statusCode: c, headers: cors, body: JSON.stringify(o) });
  if (OK.indexOf(origin) < 0 && !/\.netlify\.app$/.test(origin.replace(/^https?:\/\//, ''))) return J(403, { error: 'forbidden' });
  if (!process.env.SUPA_SERVICE_KEY) return J(500, { error: 'no_key' });
  let b = {}; try { b = JSON.parse(event.body || '{}'); } catch (e) { return J(400, { error: 'bad_json' }); }
  const PATCH = (path, body) => M.rest(path, { method: 'PATCH', headers: M.sh({ Prefer: 'return=minimal' }), body: JSON.stringify(body) });
  try {
    const s = await M.settings(); const pub = M.publicSettings(s);
    const price = size => size === '6x9' ? pub.price_6x9 : pub.price_4x6;

    if (b.action === 'status') {
      const camps = await M.rest('mail_campaigns?select=*&order=created_at.desc&limit=25');
      const out = [];
      for (const c of camps) {
        const tag = 'mail-' + String(c.id).slice(0, 8);
        const pcs = await M.rest('mail_pieces?select=status,code&campaign_id=eq.' + c.id + '&limit=6000');
        const byId = {};
        (await M.rest('customers?select=id,diagnostic_date,arrival_window,sold_type&utm_campaign=eq.' + tag + '&limit=500')).forEach(l => { byId[l.id] = l; });
        const codes = pcs.map(p => p.code).filter(Boolean);
        for (let i = 0; i < codes.length; i += 150) {
          (await M.rest('customers?select=id,diagnostic_date,arrival_window,sold_type&utm_content=in.(' + codes.slice(i, i + 150).join(',') + ')&limit=500')).forEach(l => { byId[l.id] = l; });
        }
        const leads = Object.values(byId);
        const cnt = {}; pcs.forEach(p => { cnt[p.status] = (cnt[p.status] || 0) + 1; });
        out.push(Object.assign({}, c, { tag, pieces: cnt, leads: leads.length, booked: leads.filter(l => l.arrival_window || l.diagnostic_date).length, sold: leads.filter(l => l.sold_type).length }));
      }
      return J(200, { ok: true, settings: pub, audiences: M.AUDIENCES, campaigns: out });
    }

    if (b.action === 'track') {
      // Read-only: asks Lob where each live (printed) card is. Test cards never mail, so they are skipped.
      const s2 = await M.settings();
      if (!/^live_/.test(s2.live_key || '')) return J(400, { error: 'no_live_key' });
      const pcs = await M.rest('mail_pieces?select=id,code,lob_id,sent_at,to_address&mode=eq.live&lob_id=not.is.null&order=sent_at.desc&limit=' + Math.min(50, Number(b.limit) || 20));
      const out = [];
      for (const p of pcs) {
        try {
          const r = await fetch('https://api.lob.com/v1/postcards/' + encodeURIComponent(p.lob_id), { headers: { Authorization: 'Basic ' + Buffer.from(s2.live_key + ':').toString('base64') } });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) { out.push({ code: p.code, error: 'Lob HTTP ' + r.status }); continue; }
          const ev = (j.tracking_events || []).map(e => ({ name: e.name, type: e.type, at: e.time || e.date_created, location: e.location || null }));
          out.push({ code: p.code, city: (p.to_address || {}).address_city, sent_at: p.sent_at, send_date: j.send_date || null,
            expected_delivery_date: j.expected_delivery_date || null, latest: ev.length ? ev[ev.length - 1] : null, events: ev });
        } catch (e) { out.push({ code: p.code, error: String(e.message || e).slice(0, 200) }); }
      }
      return J(200, { ok: true, pieces: out });
    }

    if (b.action === 'preview' || b.action === 'create') {
      if (!M.AUDIENCES[b.audience]) return J(400, { error: 'bad_audience' });
      const params = Object.assign({}, b.params || {});
      const size = params.size === '6x9' ? '6x9' : '4x6';
      const built = await M.buildAudience(b.audience, params, pub);
      const est = Math.round(built.pieces.length * price(size) * 100) / 100;
      if (b.action === 'preview') {
        return J(200, { ok: true, count: built.pieces.length, excluded: built.excluded, scanned: built.total, est_cost: est, price_each: price(size),
          sample: built.pieces.slice(0, 6).map(p => ({ city: p.to_address.address_city, line1: p.to_address.address_line1, name: p.to_address.name, merge: p.merge })) });
      }
      if (!built.pieces.length) return J(400, { error: 'empty_audience' });
      const name = String(b.name || (M.AUDIENCES[b.audience] + ' ' + new Date().toISOString().slice(0, 10))).slice(0, 120);
      const camp = (await M.rest('mail_campaigns', { method: 'POST', headers: M.sh({ Prefer: 'return=representation' }),
        body: JSON.stringify({ name, audience: b.audience, size, params: { radius_miles: params.radius_miles, max_pieces: params.max_pieces, max_cost: params.max_cost, created_by: String(b.by || '').slice(0, 40) }, piece_count: built.pieces.length, est_cost: est }) }))[0];
      for (let i = 0; i < built.pieces.length; i += 500) {
        await M.rest('mail_pieces', { method: 'POST', headers: M.sh({ Prefer: 'return=minimal' }),
          body: JSON.stringify(built.pieces.slice(i, i + 500).map(p => ({ campaign_id: camp.id, customer_id: p.customer_id, to_address: p.to_address, merge: p.merge }))) });
      }
      return J(200, { ok: true, campaign: camp, excluded: built.excluded });
    }

    if (b.action === 'sample') {
      // One card to an address Dennis types (himself). Live = real print (~$1) and needs the live key; bulk
      // live sends stay off until lob_api.live_enabled. Test = proof PDF only.
      if (!M.AUDIENCES[b.audience]) return J(400, { error: 'bad_audience' });
      const t = b.to || {};
      const to = { name: String(t.name || '').slice(0, 40), address_line1: String(t.line1 || '').slice(0, 64), address_city: String(t.city || '').slice(0, 200), address_state: String(t.state || '').toUpperCase().slice(0, 2), address_zip: String(t.zip || '').slice(0, 10) };
      if (!to.name || !/^\d/.test(to.address_line1) || !to.address_city || !/^[A-Z]{2}$/.test(to.address_state) || !/^\d{5}/.test(to.address_zip)) return J(400, { error: 'bad_address', message: 'Fill in name, street, city, 2-letter state and ZIP.' });
      const live = b.live === true;
      if (live && !pub.live_ready) return J(400, { error: 'no_live_key', message: 'Add your Lob live key (lob_api.live_key) and a payment card in Lob first.' });
      if (!live && !pub.test_ready) return J(400, { error: 'no_test_key' });
      const city = to.address_city.replace(/\b\w/g, c => c.toUpperCase());
      const merge = { city, near_city: city, installer_line: 'Was your system installed by SunPower in 2017? If they no longer service it, we do.', name_suffix: b.audience === 'winback' ? ', ' + to.name.split(' ')[0] : '' };
      Object.assign(merge, M.localMerge('sunrun', to, await M.regionOverrides())); // local incentive/peak/fine lines from the address
      const camp = (await M.rest('mail_campaigns', { method: 'POST', headers: M.sh({ Prefer: 'return=representation' }),
        body: JSON.stringify({ name: 'Sample to self — ' + M.AUDIENCES[b.audience], audience: b.audience, size: '4x6', status: 'sending', approved_by: String(b.by || '').slice(0, 40), approved_at: new Date().toISOString(), params: { sample: true, live }, piece_count: 1, est_cost: live ? pub.price_4x6 : 0 }) }))[0];
      await M.rest('mail_pieces', { method: 'POST', headers: M.sh({ Prefer: 'return=minimal' }), body: JSON.stringify({ campaign_id: camp.id, customer_id: null, to_address: to, merge }) });
      const r = await M.sendCampaign(camp.id, { forceLive: live });
      const pc = (await M.rest('mail_pieces?campaign_id=eq.' + camp.id + '&select=status,lob_url,error'))[0] || {};
      return J(200, { ok: pc.status === 'sent', mode: r.mode, url: pc.lob_url, error: pc.error });
    }

    const camp = b.campaign_id ? (await M.rest('mail_campaigns?id=eq.' + encodeURIComponent(b.campaign_id) + '&select=*'))[0] : null;
    if (!camp) return J(404, { error: 'not_found' });

    if (b.action === 'proof') {
      if (!pub.test_ready) return J(400, { error: 'no_test_key', message: 'Add your Lob test key to app_config lob_api.test_key first.' });
      const r = await M.sendCampaign(camp.id, { proof: true, limit: 3 });
      await PATCH('mail_campaigns?id=eq.' + camp.id, { results: Object.assign({}, camp.results || {}, { proofs: r.urls, proofs_at: new Date().toISOString() }) });
      return J(200, { ok: true, proofs: r.urls });
    }

    if (b.action === 'send') {
      if (['draft', 'sending'].indexOf(camp.status) < 0) return J(400, { error: 'not_sendable', status: camp.status });
      const wantLive = b.live === true;
      if (wantLive && !pub.live_enabled) return J(400, { error: 'live_not_enabled', message: 'Live mail is off. Only test sends are possible until lob_api.live_enabled is true with a live key.' });
      if (!wantLive && !pub.test_ready) return J(400, { error: 'no_test_key' });
      if (wantLive) {
        const cap = Number(b.max_cost || (camp.params || {}).max_cost) || 0;
        const cost = camp.piece_count * price(camp.size);
        if (!cap) return J(400, { error: 'need_budget_cap', message: 'Set a budget cap before a live send.' });
        if (cost > cap) return J(400, { error: 'over_cap', message: 'Estimated $' + cost.toFixed(2) + ' is over the $' + cap + ' cap.' });
      }
      await PATCH('mail_campaigns?id=eq.' + camp.id, { status: 'sending', approved_by: String(b.by || '').slice(0, 40), approved_at: new Date().toISOString(),
        params: Object.assign({}, camp.params || {}, { live: wantLive, max_cost: Number(b.max_cost || (camp.params || {}).max_cost) || null }) });
      const base = process.env.URL || 'https://fixmy.energy';
      await fetch(base + '/.netlify/functions/mail-send-background', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ campaign_id: camp.id }) }).catch(() => {});
      return J(200, { ok: true, mode: wantLive ? 'live' : 'test', queued: camp.piece_count });
    }

    if (b.action === 'cancel') {
      if (camp.status === 'sent') return J(400, { error: 'already_sent' });
      await PATCH('mail_pieces?campaign_id=eq.' + camp.id + '&status=eq.pending', { status: 'canceled' });
      await PATCH('mail_campaigns?id=eq.' + camp.id, { status: 'canceled' });
      return J(200, { ok: true });
    }
    return J(400, { error: 'bad_action' });
  } catch (e) {
    return J(500, { error: String(e.message || e).slice(0, 500) });
  }
};
