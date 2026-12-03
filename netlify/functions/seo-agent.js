// SEO Agent — runs every Thursday ~8am PT (see netlify.toml), or on demand via
// run-agent-background.js?agent=seo.
// Reads the seo_metrics / seo_queries data pulled by seo-insights.js plus lead
// attribution from the customers table, and writes prioritized, concrete SEO
// recommendations to the admin Agent Inbox (agent_reports, agent='seo').
// Env vars required: ANTHROPIC_KEY, SUPA_SERVICE_KEY

const SUPA_URL  = process.env.SUPABASE_URL || 'https://kbtobyoumvbcxfbugsid.supabase.co';
const SUPA_REST = SUPA_URL + '/rest/v1';

async function supaGet(path, key) {
  const resp = await fetch(SUPA_REST + path, {
    headers: { apikey: key, Authorization: 'Bearer ' + key, Accept: 'application/json' }
  });
  if (!resp.ok) throw new Error('Supabase GET ' + path + ' failed: ' + resp.status + ' ' + await resp.text());
  return resp.json();
}

async function supaInsert(table, row, key) {
  const resp = await fetch(SUPA_REST + '/' + table, {
    method: 'POST',
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(row)
  });
  if (!resp.ok) throw new Error('Supabase INSERT ' + table + ' failed: ' + resp.status + ' ' + await resp.text());
}

function normalizePriority(p) {
  const s = (p || '').toLowerCase();
  if (s === 'urgent') return 'urgent';
  if (s === 'high' || s === 'medium') return 'high';
  return 'normal';
}

async function callClaude(messages, tools, system) {
  const resp = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.ANTHROPIC_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: 'claude-sonnet-5-5', max_tokens: 12000, system, tools, messages })
  });
  if (!resp.ok) throw new Error('Claude API error: ' + resp.status + ' ' + await resp.text());
  return resp.json();
}

const DATA_TOOLS = [
  {
    name: 'get_seo_metrics',
    description: 'Daily Search Console metrics (clicks, impressions, CTR, avg position) plus GA4 sessions/conversions where available, for the last N days. Sorted oldest → newest.',
    input_schema: { type: 'object', properties: { days_back: { type: 'number', description: 'e.g. 90' } }, required: ['days_back'] }
  },
  {
    name: 'get_top_queries',
    description: 'Latest weekly snapshot of top search queries and top pages with clicks, impressions, CTR, and position.',
    input_schema: { type: 'object', properties: {} }
  },
  {
    name: 'get_lead_outcomes',
    description: 'Lead counts from the last 30 days grouped by lead_source and utm_source, showing which channels produce actual pipeline.',
    input_schema: { type: 'object', properties: {} }
  }
];

const WRITE_TOOL = {
  name: 'write_recommendation',
  description: 'Save one actionable SEO recommendation to the admin Agent Inbox. Be concrete: name the exact page/query, the exact change, and the expected effect. One call per recommendation, max 5 per run, most important first.',
  input_schema: {
    type: 'object',
    properties: {
      priority: { type: 'string', enum: ['urgent', 'high', 'normal'] },
      title:    { type: 'string', description: 'Short imperative headline' },
      body:     { type: 'string', description: 'The recommendation: what to change, why, expected outcome. Plain text.' },
      action_url: { type: 'string', description: 'Optional URL (page to edit, GSC report, etc.)' }
    },
    required: ['priority', 'title', 'body']
  }
};

const PROPOSE_TOOL = {
  name: 'propose_title_meta_change',
  description: 'Open a GitHub pull request that rewrites ONE static page\'s <title> and meta description, and start tracking it as an experiment (baseline now, measured ~2 weeks after Dennis merges). Use this for any title/meta fix instead of write_recommendation. Works only for static pages (blog posts and root .html pages) — NOT the homepage or the installer pages /sunpower /titan /sunnova etc. (their titles are set by JavaScript). One per page; max 3 per run. Title 20-65 chars, meta 110-160 chars, no unverifiable claims.',
  input_schema: { type: 'object', properties: {
    page_url: { type: 'string', description: 'e.g. /blog/sunpower-out-of-business' },
    new_title: { type: 'string' }, new_meta: { type: 'string' },
    hypothesis: { type: 'string', description: 'Why this should raise CTR/position, citing the exact query/impression data' }
  }, required: ['page_url', 'new_title', 'new_meta', 'hypothesis'] }
};

// Hands new-article ideas to the content engine (2026-11-23, per Dennis), instead of filing them as recommendations.
const TOPIC_TOOL = {
  name: 'suggest_blog_topic',
  description: 'Queue ONE blog article idea for the content engine (it drafts 1 article a week for Dennis to approve). Use this instead of write_recommendation for any "write a page/article about X" idea. Max 3 per run.',
  input_schema: { type: 'object', properties: {
    topic: { type: 'string', description: 'The article topic or question it answers' },
    target_query: { type: 'string', description: 'The search query it should rank for' },
    evidence: { type: 'string', description: 'The data behind it, e.g. "query X: 340 impressions at position 38, no dedicated page"' }
  }, required: ['topic', 'evidence'] }
};

async function runTool(name, input, key) {
  switch (name) {
    case 'get_seo_metrics': {
      const days = Math.min(input.days_back || 90, 400);
      const since = new Date(); since.setUTCDate(since.getUTCDate() - days);
      const rows = await supaGet('/seo_metrics?date=gte.' + since.toISOString().slice(0, 10) + '&order=date.asc&limit=400', key);
      return rows.length ? JSON.stringify(rows) : 'No data yet — seo-insights.js has not pulled Search Console data (GSC_SERVICE_ACCOUNT may not be configured).';
    }
    case 'get_top_queries': {
      const latest = await supaGet('/seo_queries?select=date&order=date.desc&limit=1', key);
      if (!latest.length) return 'No query snapshots yet.';
      const rows = await supaGet('/seo_queries?date=eq.' + latest[0].date + '&order=clicks.desc&limit=80', key);
      return JSON.stringify(rows);
    }
    case 'get_lead_outcomes': {
      const since = new Date(); since.setUTCDate(since.getUTCDate() - 30);
      // Live leads only: Black Box / permit-list rows are prospecting data, not leads (they
      // used to swamp this tally as "orphaned_list / no-utm"), and PostgREST caps a read at 1,000 rows.
      const rows = await supaGet('/customers?select=lead_source,utm_source,sold_type,partial_capture&created_at=gte.' + since.toISOString() +
        '&and=(or(black_box.is.null,black_box.eq.false),or(archived.is.null,archived.eq.false),or(lead_source.is.null,lead_source.neq.orphaned_list))&limit=1000', key);
      const agg = {};
      rows.forEach(r => {
        const k = (r.lead_source || 'unknown') + ' / ' + (r.utm_source || 'no-utm');
        agg[k] = agg[k] || { leads: 0, partials: 0, sold: 0 };
        agg[k].leads++;
        if (r.partial_capture) agg[k].partials++;
        if (r.sold_type) agg[k].sold++;
      });
      return JSON.stringify(agg);
    }
    case 'propose_title_meta_change': {
      if (global.__seoProposals >= 3) return 'Limit reached: 3 proposals per run.';
      global.__seoProposals = (global.__seoProposals || 0) + 1;
      return JSON.stringify(await require('./lib/seo-loop').proposeChange(input, key, global.__seoBatch || (global.__seoBatch = {})));
    }
    case 'suggest_blog_topic': {
      if ((global.__seoTopics || 0) >= 3) return 'Limit reached: 3 topics per run.';
      global.__seoTopics = (global.__seoTopics || 0) + 1;
      const C = require('./lib/content');
      const cur = (await C.stateGet('content_topic_ideas', key)) || { items: [] };
      const items = (cur.items || []).filter(x => x && x.topic && Date.now() - new Date(x.at).getTime() < 60 * 86400000);
      if (items.some(x => x.topic.toLowerCase() === String(input.topic || '').toLowerCase())) return 'Already queued.';
      items.push({ topic: String(input.topic || '').slice(0, 200), target_query: String(input.target_query || '').slice(0, 120), evidence: String(input.evidence || '').slice(0, 400), at: new Date().toISOString() });
      return (await C.stateSet('content_topic_ideas', { items: items.slice(-10) }, key)) ? 'Queued for the content engine.' : 'Could not save.';
    }
    case 'write_recommendation':
      await supaInsert('agent_reports', {
        agent: 'seo', priority: normalizePriority(input.priority),
        title: input.title, body: input.body, action_url: input.action_url || null
      }, key);
      return 'Saved.';
    default:
      return 'Unknown tool: ' + name;
  }
}

const SYSTEM = `You are the SEO analyst for Solar Review (domain fixmy.energy), a solar repair / diagnostics / battery retrofit / new-solar company.

Context you must factor in:
- SERVICE AREA (authoritative, per Dennis): California (San Diego, Southern California: LA, Orange, Riverside, San Bernardino / Inland Empire; Northern California), Utah (Salt Lake City, St. George), Texas (Austin), Nevada (Las Vegas), Colorado and Wyoming. Austin, San Bernardino, LA, Orange, Riverside, Salt Lake and St. George pages are TARGET MARKETS we are actively trying to grow. NEVER recommend noindexing, removing or "de-prioritizing" a location page as off-market. For a weak location page, recommend making it stronger (more local content, internal links, title/meta).
- Do not frame the company as San Diego-only in titles you propose; name San Diego only on San Diego pages.
- Site structure: homepage, /book (noindexed ads lander), 24 static closed-installer pages (/sunpower /titan /sunnova /freedom-forever /adt-solar etc. in installers/), the /defunct-solar-installers hub, regional hubs (/southern-california-solar-repair, Utah, /southern-utah-solar-repair, /austin-solar-repair), county and city pages, service pages and a blog that grows by ~2 posts a week.
- Strategy: own "did <installer> go out of business" and orphaned-installer queries, solar repair symptom queries, battery-retrofit and incentive queries, and local "solar repair <city>" queries in every market above.
- Lead attribution: get_lead_outcomes counts live leads only (Black Box prospect rows are excluded). Many website bookings carry no UTM, and that is known; do not file it again as a recommendation.
- The business goal is booked evaluations, not traffic. Weigh queries by commercial intent.

SELF-CORRECTION LOOP: your title/meta fixes are NOT just advice. Use propose_title_meta_change to open a pull request for Dennis to merge; each one is tracked and measured ~2 weeks after merging, and the verdicts (win/loss/rejected) come back to you in EXPERIMENT HISTORY. Learn from it: copy the pattern of titles that won, drop patterns that lost, never re-propose something Dennis rejected, and do not touch a page that is still measuring. New article ideas go to suggest_blog_topic (the content engine drafts them for Dennis to approve), not write_recommendation. Use write_recommendation only for things neither a PR nor an article can do (links, off-site work, technical fixes).\n\nEach week: pull the data, compare the recent period to the prior one, and write 2-5 concrete recommendations via write_recommendation (most important first). Good recommendations name a specific page, query, or metric and a specific change ("write a page targeting X — it gets N impressions at position 40 with no dedicated page", "title of /sunpower truncated in SERPs, shorten to ...", "CTR on query X is 1.2% at position 4 — rewrite the meta description"). If data is missing or too thin to analyze, write ONE 'normal' recommendation explaining exactly what setup step is missing and stop.`;

exports.handler = async function() {
  const key = process.env.SUPA_SERVICE_KEY;
  if (!process.env.ANTHROPIC_KEY || !key) {
    console.log('seo-agent: ANTHROPIC_KEY / SUPA_SERVICE_KEY not set — skipping');
    return { statusCode: 200, body: JSON.stringify({ skipped: 'missing env vars' }) };
  }

  const today = new Date().toISOString().slice(0, 10);
  const _fb = await require('./lib/agent-replies').loadFeedback('seo', key);
  const loop = require('./lib/seo-loop');
  global.__seoProposals = 0;
  // 1) advance experiments (PR merged/closed, measure finished ones) — deterministic, not LLM
  let synced = { applied: 0, rejected: 0, measured: [] };
  try { synced = await loop.syncExperiments(key); } catch (e) { console.warn('seo-agent sync:', e.message); }
  if (synced.measured.length) {
    const wins = synced.measured.filter(m => m.verdict === 'win').length, losses = synced.measured.filter(m => m.verdict === 'loss').length;
    try { await supaInsert('agent_reports', { agent: 'seo', priority: 'normal',
      title: 'SEO experiments measured — ' + wins + ' win(s), ' + losses + ' loss(es)',
      body: synced.measured.map(m => '• ' + m.page + ' [' + m.verdict.toUpperCase() + ']\n  was: ' + m.old_title + '\n  now: ' + m.new_title + '\n  ' + m.lesson).join('\n\n') +
        '\n\nThese results are fed into next week\'s recommendations automatically.', action_url: null }, key); } catch (e) {}
  }
  const _hist = await loop.history(key);
  const _ai = await require('./lib/ai-visibility').summaryText(key);
  // Do not repeat what was already filed in the last 14 days (it re-filed the same 3 items 3x on 2026-12-03).
  let _recent = '';
  try {
    const since14 = new Date(Date.now() - 14 * 86400000).toISOString();
    const rr = await supaGet('/agent_reports?select=title,created_at&agent=eq.seo&created_at=gte.' + since14 + '&order=created_at.desc&limit=40', key);
    if (rr.length) _recent = 'ALREADY FILED IN THE LAST 14 DAYS (do not file these again or reword them; only new findings):\n' + rr.map(r => '- ' + r.title).join('\n') + '\n\n';
  } catch (e) {}
  const messages = [{
    role: 'user',
    content: _fb.text + _hist + _ai + _recent + 'Run your weekly SEO analysis. Today is ' + today + '. Gather data with get_seo_metrics (90 days), get_top_queries, and get_lead_outcomes, then write your recommendations.'
  }];

  try {
    let turns = 0, wrote = 0;
    const tools = DATA_TOOLS.concat([WRITE_TOOL, PROPOSE_TOOL, TOPIC_TOOL]); global.__seoTopics = 0; global.__seoProposals = 0; global.__seoBatch = {};
    while (turns++ < 10) {
      const response = await callClaude(messages, tools, SYSTEM);
      messages.push({ role: 'assistant', content: response.content });
      if (response.stop_reason !== 'tool_use') break;
      const results = [];
      for (const block of response.content) {
        if (block.type !== 'tool_use') continue;
        if (block.name === 'write_recommendation') wrote++;
        let out;
        try { out = await runTool(block.name, block.input, key); }
        catch (e) { out = 'Tool error: ' + e.message; }
        results.push({ type: 'tool_result', tool_use_id: block.id, content: String(out).slice(0, 40000) });
      }
      messages.push({ role: 'user', content: results });
    }
    console.log('seo-agent: done —', wrote, 'recommendations written');
    return { statusCode: 200, body: JSON.stringify({ ok: true, recommendations: wrote, experiments: { applied: synced.applied, rejected: synced.rejected, measured: synced.measured.length } }) };
  } catch (e) {
    console.error('seo-agent:', e.message);
    return { statusCode: 500, body: JSON.stringify({ error: e.message }) };
  }
};
