// Runs queued Meta Marketing API jobs now (see lib/meta-jobs.js). Scheduled twin: meta-ads-jobs-tick.js
const { runJobs } = require('./lib/meta-jobs');
exports.handler = async () => {
  try { const r = await runJobs(); return { statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r) }; }
  catch (e) { return { statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: String(e.message || e) }) }; }
};
