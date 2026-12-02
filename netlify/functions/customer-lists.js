// Manual run of lib/customer-lists.js. ?dry=1 = counts only, nothing sent.
const { run } = require('./lib/customer-lists');
exports.handler = async (event) => {
  const dry = !!(event.queryStringParameters || {}).dry;
  try { return { statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(await run({ dry }), null, 1) }; }
  catch (e) { return { statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: String(e.message || e) }) }; }
};
