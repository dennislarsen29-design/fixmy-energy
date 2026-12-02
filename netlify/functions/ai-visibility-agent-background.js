// Scheduled entry for the weekly AI search check (15-min background budget). Logic: ai-visibility-agent.js.
exports.handler = require('./ai-visibility-agent').handler;
