// Every 5 minutes: run any queued Meta Marketing API jobs. No jobs = no API calls.
const { runJobs } = require('./lib/meta-jobs');
exports.handler = async () => { try { await runJobs(); } catch (e) { console.warn('meta-ads-jobs-tick', e.message); } return { statusCode: 200, body: 'ok' }; };
