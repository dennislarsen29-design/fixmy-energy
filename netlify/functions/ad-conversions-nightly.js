// Daily: send new evaluation-held / job-sold results to Google and Meta (only once approved).
const { run } = require('./lib/ad-conversions');
exports.handler = async () => { try { console.log('ad-conversions', JSON.stringify(await run({}))); } catch (e) { console.warn('ad-conversions', e.message); } return { statusCode: 200, body: 'ok' }; };
