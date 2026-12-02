// indexnow-ping (daily, and /.netlify/functions/indexnow-ping?all=1 to resend everything):
// reads sitemap.xml, sends every page whose lastmod changed since the last run to IndexNow,
// and records the result in pipeline_state 'indexnow_status'. New blog posts and edited pages
// reach Bing (and so ChatGPT search) the day they go live.
const IN = require('./lib/indexnow');
const C = require('./lib/content');

exports.handler = async function (event) {
  const key = process.env.SUPA_SERVICE_KEY;
  const all = event && event.queryStringParameters && event.queryStringParameters.all === '1';
  let status;
  try {
    const pages = await IN.sitemapPages();
    const seen = (key && !all) ? ((await C.stateGet('indexnow_sent', key)) || {}) : {};
    const changed = Object.keys(pages).filter(u => !(u in seen) || seen[u] !== pages[u]);
    const res = await IN.submit(changed);
    if (res.ok && key) await C.stateSet('indexnow_sent', pages, key);
    status = { at: new Date().toISOString(), ok: res.ok, sent: res.sent, total: Object.keys(pages).length, http: res.status || null, detail: res.detail || '' };
  } catch (e) {
    status = { at: new Date().toISOString(), ok: false, sent: 0, error: e.message };
  }
  if (key) { try { await C.stateSet('indexnow_status', status, key); } catch (e) {} }
  console.log('[indexnow]', JSON.stringify(status));
  return { statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(status) };
};
