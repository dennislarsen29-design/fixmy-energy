// Runs queued Google Ads API jobs now (see lib/google-ads.js runJobs). Scheduled twin: google-ads-jobs-tick.js
const { runJobs } = require('./lib/google-ads');
exports.handler = async () => {
  try { const r = await runJobs(); return { statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r) }; }
  catch (e) { return { statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: String(e.message || e) }) }; }
};
