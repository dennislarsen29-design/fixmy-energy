// AI search visibility (2026-12-02, per Dennis — Kelsey Burchard found us through ChatGPT).
// Weekly: for each homeowner question, search the web the way an AI assistant does and record whether
// Solar Review / fixmy.energy comes up, where, and who comes up instead.
// ⚠️ This is a PROXY: it uses Claude's web search, not ChatGPT itself. It shows what the search indexes
// that AI assistants read return for these questions, not ChatGPT's exact answer.
// Results: pipeline_state 'ai_visibility' {runs:[{at, results:[...]}]} (last 12 runs).
// Questions: pipeline_state 'ai_visibility_queries' {items:[...]} overrides DEFAULT_QUERIES.

const C = require('./content');

const DEFAULT_QUERIES = [
  'solar panel repair San Diego',
  'who can fix my solar inverter in San Diego',
  'SunPower went out of business who services my solar panels',
  'my solar installer went out of business what do I do California',
  'solar inverter repair Southern California',
  'Tesla Powerwall installer add battery to existing solar San Diego',
  'solar panel repair Los Angeles',
  'solar repair Salt Lake City Utah',
  'solar panel repair Las Vegas',
  'SolarEdge inverter error repair near me',
];

async function queries(key) {
  const s = await C.stateGet('ai_visibility_queries', key);
  const items = s && Array.isArray(s.items) ? s.items.filter(q => typeof q === 'string' && q.trim()) : [];
  return items.length ? items.slice(0, 15) : DEFAULT_QUERIES;
}

async function latest(key) {
  const s = await C.stateGet('ai_visibility', key);
  return s && Array.isArray(s.runs) && s.runs.length ? s.runs[s.runs.length - 1] : null;
}

// Short text block for the SEO agent's prompt.
async function summaryText(key) {
  try {
    const run = await latest(key);
    if (!run) return '';
    const lines = (run.results || []).map(r => '- "' + r.query + '": ' + (r.we_appear ? 'WE APPEAR' + (r.position ? ' (#' + r.position + ')' : '') + (r.our_url ? ' via ' + r.our_url : '') : 'NOT FOUND') +
      (r.top && r.top.length ? '; top: ' + r.top.slice(0, 3).map(t => t.name || t.domain).join(', ') : '') + (r.gap ? '; why others win: ' + r.gap : ''));
    return 'AI SEARCH VISIBILITY CHECK (' + String(run.at).slice(0, 10) + ', web-search proxy for ChatGPT/Perplexity answers):\n' + lines.join('\n') +
      '\nPrioritize title/meta fixes and blog topics that close the NOT FOUND questions.\n\n';
  } catch (e) { return ''; }
}

module.exports = { DEFAULT_QUERIES, queries, latest, summaryText };
