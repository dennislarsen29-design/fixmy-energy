// Manual run of the Google Ads spend report (read-only). Scheduled twin: google-ads-sync-nightly.js
const { run } = require('./lib/google-ads');
exports.handler = async () => {
  const r = await run();
  return { statusCode: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify({ ok: r.ok, reason: r.reason, detail: r.detail, version: r.version, accounts: r.accounts, campaigns: r.rows.length, at: r.at }) };
};
