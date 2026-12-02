// IndexNow (2026-12-02, per Dennis): tells Bing (which ChatGPT search draws on), Yandex and others that a page
// is new or changed, so it is re-crawled within hours instead of weeks. Google does not use IndexNow.
// The key file /51496a36ed07e8a55a068bfab33e17d0.txt sits in the site root and proves we own fixmy.energy.
const KEY = '51496a36ed07e8a55a068bfab33e17d0';
const HOST = 'fixmy.energy';
const SITE = 'https://' + HOST;

async function submit(urls) {
  const list = Array.from(new Set((urls || []).filter(u => typeof u === 'string' && u.indexOf(SITE) === 0))).slice(0, 10000);
  if (!list.length) return { ok: true, sent: 0 };
  const r = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: HOST, key: KEY, keyLocation: SITE + '/' + KEY + '.txt', urlList: list })
  });
  // 200 = accepted, 202 = accepted (key check pending). Anything else is a real failure.
  return { ok: r.status === 200 || r.status === 202, status: r.status, sent: list.length, detail: r.ok ? '' : (await r.text()).slice(0, 300) };
}

// Pages in sitemap.xml with their lastmod.
async function sitemapPages() {
  const r = await fetch(SITE + '/sitemap.xml', { headers: { 'User-Agent': 'solar-review-indexnow' } });
  if (!r.ok) throw new Error('sitemap HTTP ' + r.status);
  const x = await r.text(), out = {};
  for (const m of x.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = (m[1].match(/<loc>\s*([^<]+?)\s*<\/loc>/) || [])[1];
    const lm = (m[1].match(/<lastmod>\s*([^<]+?)\s*<\/lastmod>/) || [])[1] || '';
    if (loc) out[loc] = lm;
  }
  return out;
}

module.exports = { KEY, submit, sitemapPages };
