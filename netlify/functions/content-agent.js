// Content engine — weekly drafting agent (2026-11-23, per Dennis).
// Drafts TWO blog articles (Wed + Fri) + THREE short posts (Mon tip, Wed closed-installer help, Sat battery/outage)
// + ONE customer-review post (Fri, Facebook + Instagram only) from pipeline_state 'approved_reviews' (2026-12-01, per Dennis: 4 posts a week) into content_posts (status 'draft').
// Nothing is published here: Dennis approves each item in the portal (Agents -> Content), then
// content-publish posts it at its scheduled time. Builds on the Google Business posts already written
// (agent_reports agent='gbp') for voice and to avoid repeating topics.
// Manual run: run-agent-background?agent=content (add &force=1 to draft a second batch for the same week).
// Env: ANTHROPIC_KEY, SUPA_SERVICE_KEY.
const C = require('./lib/content');
let feedback = { loadFeedback: async function () { return { text: '', ids: [] }; } };
try { feedback = require('./lib/agent-replies'); } catch (e) {}

const SYSTEM = [
  'You are the content writer for Solar Review (website fixmy.energy, phone (619) 777-6527), a solar diagnostics, repair, warranty-claim and battery company.',
  'We service systems from ANY installer, including companies that went out of business (SunPower, Titan Solar, Sunnova, Sullivan Solar, Freedom Forever and others). Services: free solar evaluation, diagnostics, inverter repair/replacement, warranty claims, Tesla Powerwall battery add-ons, system expansions, new solar through partners.',
  'Service area for copy: California, Utah, Texas, Nevada, Colorado and Wyoming (Southern California, Northern California, Salt Lake City, St. George, Austin, Las Vegas). Do not frame Solar Review as a San Diego-only company or default to San Diego; name San Diego only when a post is about something local there (e.g. SDCP or SDG&E). Hashtags must not be San Diego-only.',
  'Voice: a regular homeowner who has spent about a decade in solar talking to neighbors. Plain words, short sentences, specific and useful, never hype.',
  'HARD RULES (every piece): no prices, no dollar figures, no savings amounts, no incentive or rebate amounts, no percentages, no review counts, no "guarantee". Incentives "may" be available, eligibility is set by others. Never claim to be certified by, partnered with or authorized by a manufacturer (Tesla, SolarEdge, Enphase, etc.). Never invent statistics, customer stories, quotes or names. Do not name a specific customer. Only state facts that are generally true and widely documented; when unsure, leave it out.',
  'California facts you may use: grid-tied solar without a battery shuts off during an outage (anti-islanding, a safety rule); electricity costs most roughly 4-9 pm when solar output has dropped; a NEM true-up settles a year of credits at once; manufacturer warranties usually survive an installer closing, what is lost is the company that files the claim and does the labor; a system can underperform while looking normal from the ground.',
  'BLOGS: write TWO articles (blog and blog2) on different search questions, each 900-1400 words, written to answer one real homeowner search question. Use h2 sections (4-6), short paragraphs, a list where it helps. Link to 2-4 of our existing pages using root-relative links from the list you are given (e.g. /blog/sunpower-out-of-business, /book). No external links. Do not include a title h1, CTA boxes or an FAQ section in body_html (the page adds those). 3-4 FAQ items that a homeowner would actually ask, answers 1-3 sentences. Pick a topic NOT already covered by an existing blog page.',
  'SHORT POSTS: three different topics, different from each other and from the recent Google Business posts. For each give: gbp (Google Business Profile, 600-1100 characters, no hashtags, ends with "Call (619) 777-6527 or book a free evaluation at fixmy.energy"); facebook (500-900 characters, friendly, 0-2 hashtags, ends with the same call to action); instagram (300-700 characters, hook in the first line, 4-7 relevant hashtags at the end, says "link in bio" instead of a URL); nextdoor (350-700 characters, neighbor-to-neighbor tone from Dennis, no hashtags, no hard sell, ends with the phone number). At most one emoji per post.',
  'The three short posts, IN THIS ORDER: (1) a practical quick tip (how to check your system, what an error light means, how to read the bill or the true-up, when to call); (2) help for owners of a solar company that closed (name a real closed installer from this list only: SunPower, Titan Solar, Sunnova, Sullivan Solar, Freedom Forever, Sunworks, Solcius, Lumio, Simply Solar, Solare Energy, PosiGen, Petersen-Dean, Sungevity) and what they should do now; (3) battery or outage topic (Powerwall backup, why solar shuts off in an outage, timely weather/outage angle for the week). Do not mention any incentive amount.'
].join('\n');

const TOOL = {
  name: 'submit_content_batch',
  description: 'Submit this week\'s two blog articles (different topics) and three short posts.',
  input_schema: {
    type: 'object',
    required: ['blog', 'blog2', 'shorts'],
    properties: {
      blog: {
        type: 'object',
        required: ['title', 'slug', 'meta_description', 'eyebrow', 'lede', 'body_html', 'faq', 'related', 'image_hint'],
        properties: {
          title: { type: 'string', description: '40-50 characters, the search question or answer (the site adds " | Solar Review")' },
          slug: { type: 'string', description: 'lowercase-words-with-dashes, 3-7 words, not an existing slug' },
          meta_description: { type: 'string', description: '120-158 characters' },
          eyebrow: { type: 'string', description: '2-4 word category, e.g. "Inverter Repair"' },
          lede: { type: 'string', description: '1-2 sentence summary shown under the title' },
          body_html: { type: 'string', description: 'Article body using only h2, h3, p, ul, ol, li, strong, em, a' },
          faq: { type: 'array', items: { type: 'object', required: ['q', 'a'], properties: { q: { type: 'string' }, a: { type: 'string' } } } },
          related: { type: 'array', items: { type: 'object', required: ['href', 'label'], properties: { href: { type: 'string' }, label: { type: 'string' } } } },
          image_hint: { type: 'string', description: 'Which kind of photo fits: inverter | array | roof | battery | panel | any' }
        }
      },
      shorts: {
        type: 'array', minItems: 3, maxItems: 3,
        items: {
          type: 'object', required: ['topic', 'headline', 'gbp', 'facebook', 'instagram', 'nextdoor', 'image_hint'],
          properties: {
            topic: { type: 'string' },
            headline: { type: 'string', description: '3-7 words, used as the text on a branded image' },
            gbp: { type: 'string' }, facebook: { type: 'string' }, instagram: { type: 'string' }, nextdoor: { type: 'string' },
            image_hint: { type: 'string', description: 'inverter | array | roof | battery | panel | any' }
          }
        }
      }
    }
  }
};
TOOL.input_schema.properties.blog2 = Object.assign({}, TOOL.input_schema.properties.blog, { description: 'A second article on a DIFFERENT topic and slug from blog' });

function mondayOf(d) { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); const wd = x.getUTCDay() || 7; x.setUTCDate(x.getUTCDate() - (wd - 1)); return x; }
function at(monday, plusDays, utcHour) { const x = new Date(monday); x.setUTCDate(x.getUTCDate() + plusDays); x.setUTCHours(utcHour, 0, 0, 0); return x.toISOString(); }
const HINT_LABELS = { inverter: ['Inverter Photo', 'Serial Number'], array: ['Solar Array', 'Roof Photo'], roof: ['Roof Photo', 'Solar Array'], battery: ['Battery Placement Wall Photo'], panel: ['Panel Placard', 'MSP Sticker Photo'] };
function orderImages(opts, hint) {
  const want = HINT_LABELS[String(hint || '').toLowerCase()] || [];
  return opts.slice().sort((a, b) => (want.indexOf(b.label) > -1) - (want.indexOf(a.label) > -1));
}

async function existingBlog() {
  try {
    const r = await fetch(C.SITE + '/sitemap.xml');
    const t = r.ok ? await r.text() : '';
    const set = {};
    (t.match(/\/blog\/[a-z0-9\-]+/g) || []).forEach(p => { set[p] = 1; });
    return Object.keys(set);
  } catch (e) { return []; }
}

exports.handler = async function (event) {
  const key = process.env.SUPA_SERVICE_KEY;
  if (!process.env.ANTHROPIC_KEY || !key) { console.error('[content-agent] missing env'); return { statusCode: 200, body: 'Missing env' }; }
  const force = ((event && event.queryStringParameters) || {}).force === '1';
  const now = new Date();
  const monday = mondayOf(now);
  const week = monday.toISOString().slice(0, 10);
  try {
    // Weeks can already hold hand-queued posts (e.g. the closed-installer series). Fill the rest of
    // the week instead of skipping it: max 2 blogs and 4 posts a week in total.
    const have = await C.sbGet('/content_posts?batch_week=eq.' + week + '&status=neq.rejected&select=id,kind', key);
    const haveBlogs = have.filter(r => r.kind === 'blog').length;
    const haveShorts = have.filter(r => r.kind === 'short').length;
    const ranWeeks = ((await C.stateGet('content_agent_weeks', key).catch(() => null)) || {}).weeks || [];
    if (!force && (ranWeeks.indexOf(week) > -1 || (haveBlogs >= 2 && haveShorts >= 4))) return { statusCode: 200, body: 'batch for ' + week + ' already drafted' };

    const [gbp, recent, blogPaths, imgs] = await Promise.all([
      C.sbGet('/agent_reports?agent=eq.gbp&select=title,body,created_at&order=created_at.desc&limit=10', key).catch(() => []),
      C.sbGet('/content_posts?select=kind,title,topic,status&order=created_at.desc&limit=60', key).catch(() => []),
      existingBlog(),
      C.imageOptions(key, 8)
    ]);
    const fb = await feedback.loadFeedback('content', key);
    const ideas = ((await C.stateGet('content_topic_ideas', key)) || {}).items || [];
    const ideasText = ideas.length ? '\n\nBLOG TOPIC IDEAS FROM THE SEO AGENT (backed by Search Console data — prefer one of these for the blog if it is not already covered):\n' + ideas.map(x => '- ' + x.topic + (x.target_query ? ' (query: ' + x.target_query + ')' : '') + ' — ' + x.evidence).join('\n') : '';
    const gbpText = gbp.map(g => '- ' + String(g.created_at).slice(0, 10) + ': ' + String(g.body || '').split('\n—')[0].slice(0, 500).replace(/\s+/g, ' ')).join('\n') || 'none yet';
    const recentText = recent.map(r => '- [' + r.kind + ', ' + r.status + '] ' + (r.title || r.topic)).join('\n') || 'none yet';
    const weekLabel = monday.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    const user = fb.text + 'Week of ' + weekLabel + '.\n\nEXISTING BLOG PAGES (do not repeat their topic; you may link to them):\n' + (blogPaths.join('\n') || '/blog') +
      '\nOther pages you may link: /book, /defunct-solar-installers, /sunpower, /titan, /sunnova, /southern-california-solar-repair\n\n' +
      'RECENT GOOGLE BUSINESS POSTS (match this voice, do not repeat these topics):\n' + gbpText + '\n\nCONTENT ALREADY DRAFTED OR PUBLISHED (do not repeat):\n' + recentText + ideasText;

    // Sonnet 5.5 rejects a forced tool_choice (type 'tool'/'any'), which made every run fail
    // since 2026-11-23. Use auto and nudge once if the model answers without the tool.
    const msgs = [{ role: 'user', content: user }];
    let out = null;
    for (let attempt = 0; attempt < 2 && !out; attempt++) {
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.ANTHROPIC_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: 'claude-sonnet-5-5', max_tokens: 16000, system: SYSTEM, tools: [TOOL], tool_choice: { type: 'auto' }, messages: msgs })
      });
      if (!resp.ok) throw new Error('Claude ' + resp.status + ' ' + (await resp.text()).slice(0, 200));
      const j = await resp.json();
      out = ((j.content || []).find(b => b.type === 'tool_use') || {}).input || null;
      if (!out) {
        msgs.push({ role: 'assistant', content: (j.content && j.content.length) ? j.content : [{ type: 'text', text: '(no answer)' }] });
        msgs.push({ role: 'user', content: 'Submit this week\'s batch now by calling submit_content_batch. Do not answer in plain text.' });
      }
    }
    if (!out || !out.blog || !Array.isArray(out.shorts)) throw new Error('no content returned');

    const flags = [];
    const rows = [];
    const used = {};
    const blogs = [out.blog, out.blog2].filter(x => x && x.title && x.body_html).slice(0, force ? 2 : Math.max(0, 2 - haveBlogs));
    blogs.forEach((b, bi) => {
      let slug = C.slugify(b.slug || b.title);
      if (blogPaths.indexOf('/blog/' + slug) > -1 || used[slug]) slug = slug + '-' + week.slice(5).replace('-', '') + (bi ? '-b' : '');
      used[slug] = 1;
      const blogText = [b.title, b.meta_description, b.lede, String(b.body_html).replace(/<[^>]+>/g, ' '), (b.faq || []).map(f => f.q + ' ' + f.a).join(' ')].join(' ');
      C.textProblems(blogText).forEach(p => flags.push('Blog ' + (bi + 1) + ' ' + p));
      rows.push({
        batch_week: week, kind: 'blog', topic: b.eyebrow, title: b.title, slug, meta_description: b.meta_description,
        body: C.sanitizeArticle(b.body_html), faq: (b.faq || []).slice(0, 5),
        channels: { eyebrow: b.eyebrow, lede: b.lede, related: (b.related || []).slice(0, 4) },
        image_options: orderImages(imgs, b.image_hint), image_url: null, image_source: null,
        scheduled_for: at(monday, bi ? 4 : 2, 16), status: 'draft'
      });
    });
    // A hand-queued post already this week is a closed-installer post, so drop the model's
    // installer slot (index 1) instead of posting two on the same theme.
    const dropInstaller = !force && haveShorts > 0;
    out.shorts.slice(0, 3).forEach((s, i) => {
      if (dropInstaller && i === 1) return;
      const ch = { gbp: s.gbp, facebook: s.facebook, instagram: s.instagram, nextdoor: s.nextdoor };
      C.CHANNELS.forEach(c => C.textProblems(ch[c]).forEach(p => flags.push('Post ' + (i + 1) + ' ' + c + ' ' + p)));
      const imgsFor = orderImages(imgs, s.image_hint);
      rows.push({
        batch_week: week, kind: 'short', topic: s.topic, title: s.headline, body: s.facebook, channels: ch,
        image_options: imgsFor, image_url: (imgsFor[0] || {}).url || null, image_source: (imgsFor[0] || {}).source || null,
        scheduled_for: at(monday, [0, 2, 5][i], 17), status: 'draft'
      });
    });
    // Review post (Friday): ONLY a real review Dennis approved, word for word, image already built
    // with scripts/build-review-graphic.js. Never written by the model. FB + IG only (the review
    // itself already lives on Google / Nextdoor).
    let reviewNote = '';
    try {
      const rq = (await C.stateGet('approved_reviews', key)) || { items: [] };
      const next = (rq.items || []).filter(r => !r.posted_at && !r.queued_week && r.image_url && r.quote && r.name)[0];
      if (next) {
        const first = String(next.name).split(' ')[0];
        const q = '"' + next.quote + '"';
        rows.push({
          batch_week: week, kind: 'short', topic: 'Customer review', title: 'Customer review: ' + next.name, body: q,
          channels: {
            facebook: 'Thank you, ' + first + ', for the 5-star review! ⭐⭐⭐⭐⭐\n\n' + q + '\n\nNot sure your solar is working the way it should? We will check it for free, with no obligation: https://fixmy.energy/book',
            instagram: '⭐⭐⭐⭐⭐ ' + q + ' — ' + next.name + '\n\nThank you, ' + first + '! Not sure your solar is working right? Free evaluation, no obligation. Link in bio.\n\n#solarrepair #solarreview #solarpanels #homesolar #customerreview'
          },
          image_options: [{ url: next.image_url, source: 'review_card', label: 'Review card' }], image_url: next.image_url, image_source: 'review_card',
          scheduled_for: at(monday, 4, 17), status: 'draft'
        });
        next.queued_week = week;
        await C.stateSet('approved_reviews', rq, key);
        reviewNote = '\nPost 4 (Fri): customer review — ' + next.name;
      } else reviewNote = '\nPost 4 (Fri): no approved review waiting. Send Claude a new Google/Nextdoor review and it will make the card.';
    } catch (e) { reviewNote = '\nPost 4 (Fri): could not read approved reviews (' + e.message + ').'; }
    await C.sbPost('/content_posts', rows, key);
    try { await C.stateSet('content_agent_weeks', { weeks: ranWeeks.concat([week]).slice(-12) }, key); } catch (e) {}
    if (ideas.length) await C.stateSet('content_topic_ideas', { items: [] }, key);   // offered once; the SEO agent re-queues anything still worth writing

    const summary = 'This week\'s content is ready to review in Agents -> Content.\n\n' + blogs.map((b, bi) => 'Blog ' + (bi + 1) + ': ' + b.title + ' (goes live ' + (bi ? 'Friday' : 'Wednesday') + ' once approved)').join('\n') + '\n' +
      out.shorts.slice(0, 3).map((s, i) => 'Post ' + (i + 1) + ' (' + ['Mon', 'Wed', 'Sat'][i] + '): ' + s.topic).join('\n') + reviewNote +
      (flags.length ? '\n\nCheck before approving: ' + flags.join('; ') : '') + '\n\nNothing is posted until you tap Approve.';
    try { await C.sbPost('/agent_reports', { agent: 'content', priority: 'normal', title: 'Content ready to approve — week of ' + weekLabel, body: summary, action_url: 'https://fixmy.energy/portal' }, key); } catch (e) {}
    return { statusCode: 200, body: 'drafted ' + rows.length + ' items for ' + week };
  } catch (e) {
    console.error('[content-agent]', e.message);
    try { await C.sbPost('/agent_reports', { agent: 'content', priority: 'urgent', title: 'Content agent error — ' + e.message.slice(0, 60), body: 'Error: ' + e.message + (/content_posts|relation|schema cache/i.test(e.message) ? '\n\nRun supabase/migrations/20261123b_content_posts.sql in the Supabase SQL editor first.' : ''), action_url: null }, key); } catch (e2) {}
    return { statusCode: 200, body: 'Error: ' + e.message };
  }
};
