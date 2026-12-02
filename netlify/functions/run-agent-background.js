// run-agent-background.js — manually triggers any scheduled agent
// GET /?agent=marketing|socials|bizdev|crm-dev
// Background function (15-min timeout) so agents can complete their full run.

const AGENTS = {
  marketing: require('./business-review-agent'),   // 2026-11-23: marketing, bizdev and crm-dev merged into the weekly business review
  review:    require('./business-review-agent'),
  socials:   require('./content-agent'),   // retired 2026-11-23: socials-agent replaced by the content engine
  bizdev:    require('./business-review-agent'),
  'crm-dev': require('./business-review-agent'),
  seo:       require('./seo-agent'),
  finance:   require('./finance-agent'),
  personal_coach: require('./personal-finance-agent'),
  roadmap:   require('./roadmap-agent'),
  coaching:  require('./coaching-agent'),
  pr:        require('./pr-research-agent'),
  content:   require('./content-agent'),
  ai:        require('./ai-visibility-agent'),
};

exports.handler = async function(event) {
  const agent = (event.queryStringParameters || {}).agent;
  if (!AGENTS[agent]) {
    return { statusCode: 400, body: 'Unknown agent: ' + agent + '. Use: marketing, socials, bizdev, crm-dev, seo, finance, personal_coach, roadmap' };
  }
  console.log('[run-agent-background] Manually triggering:', agent);
  try {
    await AGENTS[agent].handler(event);
    console.log('[run-agent-background] Completed:', agent);
    return { statusCode: 200, body: agent + ' completed successfully' };
  } catch(e) {
    console.error('[run-agent-background] Error running ' + agent + ':', e.message);
    return { statusCode: 200, body: 'Error: ' + e.message };
  }
};
