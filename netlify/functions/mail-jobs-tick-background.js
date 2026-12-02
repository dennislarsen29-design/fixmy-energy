// Mail job relay (2026-12-02): Claude queues jobs in app_config 'mail_jobs' = { jobs:[{ id, type, args, approved, status }] }
// via Supabase SQL (the dev sandbox can't reach Lob or fixmy.energy). Scheduled every 5 min; runs each pending job through
// the same mail-api handler the portal uses. Anything that prints for real (sample/send with live:true) runs only with
// approved:true, set only after Dennis says yes in chat. Jobs are claimed first so two runs can't send twice.
const api = require('./mail-api');
const M = require('./lib/mail');
const KEY = 'mail_jobs';
async function readJobs() { const r = await M.rest('app_config?key=eq.' + KEY + '&select=value'); return (r[0] && r[0].value) || { jobs: [] }; }
async function writeJobs(v) { await M.rest('app_config?on_conflict=key', { method: 'POST', headers: M.sh({ Prefer: 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify([{ key: KEY, value: v, updated_at: new Date().toISOString() }]) }); }
exports.handler = async function () {
  let v = await readJobs(); const todo = [];
  (v.jobs || []).forEach(j => { if (j && j.status === 'pending') { j.status = 'running'; j.claimed_at = new Date().toISOString(); todo.push(j.id); } });
  if (!todo.length) return { statusCode: 200, body: 'nothing' };
  await writeJobs(v);
  for (const id of todo) {
    const j = (v.jobs || []).find(x => x && x.id === id);
    const args = Object.assign({}, j.args || {}, { action: j.type });
    let result;
    if (args.live === true && j.approved !== true) result = { error: 'live job not approved' };
    else {
      try {
        const res = await api.handler({ httpMethod: 'POST', headers: { origin: 'https://fixmy.energy' }, body: JSON.stringify(args) });
        result = JSON.parse(res.body || '{}');
      } catch (e) { result = { error: String(e.message || e) }; }
    }
    v = await readJobs();
    const cur = (v.jobs || []).find(x => x && x.id === id);
    if (cur) { cur.status = result.error ? 'failed' : 'done'; cur.result = result; cur.ran_at = new Date().toISOString(); }
    await writeJobs(v);
  }
  return { statusCode: 200, body: 'ran ' + todo.length };
};
