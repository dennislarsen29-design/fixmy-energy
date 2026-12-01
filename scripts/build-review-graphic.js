// Solar Review social review graphic — the ONE template (per Dennis, 2026-12-01).
// Usage: node scripts/build-review-graphic.js spec.json
// 1 photo -> photo inside the card (David Witthoft style); 2 photos -> photos layout; none -> quote card.
// spec: { out, quote, highlight?, name, subtitle, label?, photos?: [path, path] }
//  - photos given  -> "photos" layout (quote on top, two photos, name + CTA)
//  - no photos     -> "quote card" layout (big white card)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const f = p => 'file://' + path.join(ROOT, p);
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
let q = esc(spec.quote);
if (spec.highlight) q = q.replace(esc(spec.highlight), '<span class="hl">' + esc(spec.highlight) + '</span>');
const photos = (spec.photos || []).map(p => 'file://' + path.resolve(p));
const stars = '<div class="stars">' + '★★★★★' + '</div>';
const body = photos.length === 1
  ? '<div class="card c1"><div class="p1"><img src="' + photos[0] + '"></div>' + stars + '<div class="q q1">' + q + '</div></div>'
  : photos.length
  ? stars + '<div class="q qp">&ldquo;' + q + '&rdquo;</div><div class="ph">' +
    photos.map(u => '<div class="pf"><img src="' + u + '"></div>').join('') + '</div>'
  : '<div class="card"><div class="mark">&ldquo;</div>' + stars + '<div class="q qc">' + q + '</div></div>';
const html = `<!doctype html><html><head><style>
@font-face{font-family:PF;font-weight:700;src:url(${f('assets/brand/fonts/PlayfairDisplay-700.ttf')})}
@font-face{font-family:PF;font-weight:800;src:url(${f('assets/brand/fonts/PlayfairDisplay-800.ttf')})}
@font-face{font-family:IN;font-weight:500;src:url(${f('assets/brand/fonts/Inter-500.ttf')})}
@font-face{font-family:IN;font-weight:600;src:url(${f('assets/brand/fonts/Inter-600.ttf')})}
@font-face{font-family:IN;font-weight:700;src:url(${f('assets/brand/fonts/Inter-700.ttf')})}
*{margin:0;box-sizing:border-box}
body{width:1080px;height:1350px;background:#F3ECE2;font-family:IN;color:#1B1B1B;position:relative;overflow:hidden}
.top{position:absolute;left:70px;right:72px;top:70px;display:flex;justify-content:space-between;align-items:center}
.top img{height:70px}.lab{font-weight:600;letter-spacing:5px;font-size:22px;color:#6B655C}
.main{position:absolute;left:70px;right:70px;top:190px;bottom:190px;display:flex;flex-direction:column;justify-content:center}
.stars{color:#8DC63F;font-size:70px;letter-spacing:12px;line-height:1}
.q{font-family:PF;font-weight:700;color:#1B1B1B}.hl{color:#8DC63F}
.qp{font-size:68px;line-height:1.15;margin:24px 0 46px}
.ph{display:flex;gap:26px;flex:1;min-height:0}
.pf{flex:1;background:#fff;border-radius:26px;padding:6px;box-shadow:0 6px 18px rgba(0,0,0,.08)}
.pf img{width:100%;height:100%;object-fit:cover;border-radius:21px;display:block}
.card{flex:1;overflow:hidden;background:#FBF8F3;border:2px solid #E3DACC;border-radius:34px;padding:0 66px;display:flex;flex-direction:column;justify-content:center;box-shadow:0 8px 24px rgba(0,0,0,.06)}
.mark{font-family:PF;font-weight:800;color:#8DC63F;font-size:230px;line-height:.55;height:90px;margin-bottom:40px}
.qc{font-size:88px;line-height:1.2;margin-top:44px}
.c1{padding:30px 30px 40px;justify-content:flex-start}.c1 .stars{margin:36px 0 0 8px}.p1{height:470px;border-radius:20px;overflow:hidden}.p1 img{width:100%;height:100%;object-fit:cover;display:block}.q1{font-size:72px;line-height:1.15;margin:22px 8px 0}
.bot{position:absolute;left:70px;right:70px;bottom:60px;display:flex;justify-content:space-between;align-items:center}
.nm{font-weight:600;font-size:34px}.sub{font-weight:500;font-size:22px;color:#6B655C;margin-top:4px}
.cta{background:#1B1B1B;color:#fff;border-radius:40px;padding:22px 40px;font-weight:600;font-size:27px}.cta b{color:#8DC63F;font-weight:600}
</style></head><body>
<div class="top"><img src="${f('assets/brand/logo-dark-transparent.png')}"><div class="lab">${esc(spec.label || 'GOOGLE REVIEW')}</div></div>
<div class="main">${body}</div>
<div class="bot"><div><div class="nm">${esc(spec.name)}</div><div class="sub">${esc(spec.subtitle || 'Solar Review customer')}</div></div><div class="cta">Free solar check · <b>fixmy.energy</b></div></div>
</body></html>`;
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1080, height: 1350 } });
  const tmp = path.join(require('os').tmpdir(), 'review-graphic.html'); fs.writeFileSync(tmp, html);
  await p.goto('file://' + tmp); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
  // Auto-fit: shrink the quote until everything fits (long reviews stay verbatim).
  await p.evaluate(() => {
    const q = document.querySelector('.q'), box = document.querySelector('.card') || document.querySelector('.main');
    let fs = parseFloat(getComputedStyle(q).fontSize);
    const minPh = 380; // photos layout: keep photos at least this tall
    const card = document.querySelector('.card') || box;
    const used = () => Array.from(card.children).reduce((a, c) => a + c.offsetHeight + parseFloat(getComputedStyle(c).marginTop) + parseFloat(getComputedStyle(c).marginBottom), 0);
    const over = () => document.querySelector('.ph') ? document.querySelector('.ph').clientHeight < minPh : used() > card.clientHeight - 160;
    while (over() && fs > 40) { fs -= 2; q.style.fontSize = fs + 'px'; }
  });
  await p.screenshot({ path: spec.out }); await b.close(); console.log('wrote', spec.out);
})();
