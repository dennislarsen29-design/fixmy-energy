// Every 5 minutes: run any queued Google Ads API jobs. No jobs = no API calls.
const { runJobs } = require('./lib/google-ads');
exports.handler = async () => { try { await runJobs(); } catch (e) { console.warn('google-ads-jobs-tick', e.message); } return { statusCode: 200, body: 'ok' }; };
