// Manual run of lib/ad-conversions.js. ?dry=1 = list what would be sent (nothing sent, no names).
// Real sends happen only when Dennis has approved them in app_config 'ad_conversion_settings'.
const { run } = require('./lib/ad-conversions');
exports.handler = async (event) => {
  const dry = !!(event.queryStringParameters || {}).dry;
  try { const r = await run({ dry }); return { statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r, null, 1) }; }
  catch (e) { return { statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: String(e.message || e) }) }; }
};
