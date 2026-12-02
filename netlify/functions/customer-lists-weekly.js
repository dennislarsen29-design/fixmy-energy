// Weekly: refresh the paid-customer and battery win-back lists on Google + Meta (only once approved).
const { run } = require('./lib/customer-lists');
exports.handler = async () => { try { console.log('customer-lists', JSON.stringify(await run({}))); } catch (e) { console.warn('customer-lists', e.message); } return { statusCode: 200, body: 'ok' }; };
