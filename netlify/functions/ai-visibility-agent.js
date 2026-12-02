// ai-visibility-agent — weekly AI search check (2026-12-02, per Dennis).
// Run: scheduled via ai-visibility-agent-background, or run-agent-background?agent=ai.
// For each question in lib/ai-visibility, web_search the way an AI assistant would, then report through
// report_results. Saves the run to pipeline_state 'ai_visibility', queues up to 3 "answer page" blog topics
// for the questions where we are missing (content engine drafts them; Dennis approves), and files one
// Agent Inbox summary (agent 'seo').
const AV = require('./lib/ai-visibility');
const C = require('./lib/content');

const SUPA = (process.env.SUPABASE_URL || 'https://kbtobyoumvbcxfbugsid.supabase.co') + '/rest/v1';

const REPORT = {
  name: 'report_results',
  description: 'Report what the search showed for every question. Call once, after searching all questions.',
  input_schema: { type: 'object', properties: { results: { type: 'array', items: { type: 'object', properties: {
    query: { type: 'string' },
    we_appear: { type: 'boolean', description: 'true only if fixmy.energy or "Solar Review" appeared in the results you actually saw' },
    position: { type: 'integer', description: 'rank among the businesses/sites shown (1 = first). Omit if not found.' },
    our_url: { type: 'string', description: 'the fixmy.energy URL that appeared, if any' },
    top: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, domain: { type: 'string' } } }, description: 'up to 5 businesses/sites that came up first' },
    gap: { type: 'string', description: 'one sentence: what the winners have that we may lack (e.g. a page answering this exact question, reviews, local listings)' },
    answer_page: { type: 'string', description: 'if we are missing: a plain title for a page that would directly answer this question' }
  }, required: ['query', 'we_appear'] } } }, required: ['results'] }
};

const SYSTEM = 'You check how a local solar repair company shows up when homeowners ask AI assistants and search engines questions. ' +
  'The company is Solar Review, website fixmy.energy, serving California, Utah, Texas, Nevada, Colorado and Wyoming. ' +
  'For EACH question: run one web_search with the question as written, look at the results, and note whether fixmy.energy or Solar Review appears and who comes up first. ' +
  'Only report what you actually saw in the search results. Never guess a position. Ignore ads. Then call report_results once with every question.';

async function claude(messages) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'web-search-2025-03-05' },
    body: JSON.stringify({ model: 'claude-sonnet-5-5', max_tokens: 8000, system: SYSTEM, messages,
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 16 }, REPORT] })
  });
  if (!r.ok) throw new Error('Claude API ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return r.json();
}

async function report(key, row) {
  try {
    await fetch(SUPA + '/agent_reports', { method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(row) });
  } catch (e) {}
}

exports.handler = async function () {
  const key = process.env.SUPA_SERVICE_KEY;
  if (!process.env.ANTHROPIC_KEY || !key) return { statusCode: 200, body: 'Missing ANTHROPIC_KEY or SUPA_SERVICE_KEY' };
  const qs = await AV.queries(key);
  const messages = [{ role: 'user', content: 'Check these questions:\n' + qs.map((q, i) => (i + 1) + '. ' + q).join('\n') }];
  let results = null;
  try {
    for (let turn = 0; turn < 6 && !results; turn++) {
      const resp = await claude(messages);
      messages.push({ role: 'assistant', content: resp.content });
      const tu = (resp.content || []).find(c => c.type === 'tool_use' && c.name === 'report_results');
      if (tu) { results = (tu.input && tu.input.results) || []; break; }
      if (resp.stop_reason === 'pause_turn') continue;
      messages.push({ role: 'user', content: 'Now call report_results with every question.' });
    }
  } catch (e) {
    await report(key, { agent: 'seo', priority: 'normal', title: 'AI search check failed', body: 'The weekly AI search check could not run: ' + e.message, action_url: null });
    return { statusCode: 200, body: 'failed: ' + e.message };
  }
  if (!results) {
    await report(key, { agent: 'seo', priority: 'normal', title: 'AI search check returned nothing', body: 'The search ran but no results were reported. It will try again next week.', action_url: null });
    return { statusCode: 200, body: 'no results' };
  }
  // keep only questions we asked; normalize
  const clean = results.filter(r => r && r.query).slice(0, qs.length).map(r => ({
    query: String(r.query).slice(0, 200), we_appear: !!r.we_appear,
    position: r.we_appear && Number.isInteger(r.position) && r.position > 0 ? r.position : null,
    our_url: r.we_appear && /fixmy\.energy/.test(r.our_url || '') ? String(r.our_url).slice(0, 200) : null,
    top: (Array.isArray(r.top) ? r.top : []).slice(0, 5).map(t => ({ name: String(t.name || '').slice(0, 80), domain: String(t.domain || '').slice(0, 80) })),
    gap: String(r.gap || '').slice(0, 300), answer_page: r.we_appear ? '' : String(r.answer_page || '').slice(0, 140)
  }));
  const run = { at: new Date().toISOString(), proxy: 'claude web_search', results: clean };
  const prev = (await C.stateGet('ai_visibility', key)) || { runs: [] };
  const runs = (prev.runs || []).concat([run]).slice(-12);
  await C.stateSet('ai_visibility', { runs }, key);

  // Answer pages: queue up to 3 missing questions for the content engine (it drafts; Dennis approves).
  const missing = clean.filter(r => !r.we_appear && r.answer_page);
  let queued = 0;
  if (missing.length) {
    const cur = (await C.stateGet('content_topic_ideas', key)) || { items: [] };
    const items = (cur.items || []).filter(x => x && x.topic && Date.now() - new Date(x.at).getTime() < 60 * 86400000);
    for (const m of missing) {
      if (queued >= 3) break;
      if (items.some(x => x.topic.toLowerCase() === m.answer_page.toLowerCase() || (x.target_query || '').toLowerCase() === m.query.toLowerCase())) continue;
      items.push({ topic: m.answer_page, target_query: m.query, evidence: 'AI search check: we did not come up for this question' + (m.gap ? ' (' + m.gap + ')' : '') + '. Write a page that answers it directly in the first paragraph.', at: new Date().toISOString(), source: 'ai_visibility' });
      queued++;
    }
    if (queued) await C.stateSet('content_topic_ideas', { items: items.slice(-10) }, key);
  }

  const found = clean.filter(r => r.we_appear).length;
  const prevRun = (prev.runs || [])[(prev.runs || []).length - 1];
  const prevFound = prevRun ? (prevRun.results || []).filter(r => r.we_appear).length : null;
  const body = clean.map(r => (r.we_appear ? '✓ ' : '✗ ') + r.query + (r.we_appear ? (r.position ? ' — #' + r.position : ' — found') : ' — not found') +
    (r.top.length ? '\n   top: ' + r.top.slice(0, 3).map(t => t.name || t.domain).join(', ') : '')).join('\n') +
    '\n\n' + (queued ? queued + ' answer-page topic(s) queued for the content engine. They show up as drafts in Agents → Content to approve.' : 'No new answer-page topics queued.') +
    '\n\nThis uses web search as a stand-in for ChatGPT/Perplexity answers, so it shows the pages AI assistants read, not their exact wording.';
  await report(key, { agent: 'seo', priority: 'normal', title: 'AI search check: found for ' + found + ' of ' + clean.length + ' questions' + (prevFound != null ? ' (last week ' + prevFound + ')' : ''), body, action_url: null });
  return { statusCode: 200, body: JSON.stringify({ found, total: clean.length, queued }) };
};
