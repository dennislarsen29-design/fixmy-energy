// Nightly Google Ads spend report (scheduled in netlify.toml). Same code as google-ads-sync.js.
const { run } = require('./lib/google-ads');
exports.handler = async () => { const r = await run(); return { statusCode: 200, body: JSON.stringify({ ok: r.ok, reason: r.reason }) }; };
