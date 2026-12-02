// POST /api/test/demo — the recorded reference runs for one agent.
// These are the sample preview runs of 30 Nov 2026 (reference data), not a
// live simulation. Live scoring happens through /api/test/tools.
const lab = require('../_lib/lab');
const { parseBody, sendJson } = require('../_lib/guard');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, {});
  const input = req.method === 'GET' ? (req.query || {}) : parseBody(req);
  const agent = String(input.agent || '').toLowerCase();
  const runs = lab.recordedRuns(agent);
  if (!runs) {
    return sendJson(res, 400, { error: 'unknown agent', agents: lab.AGENTS.map((a) => a.slug) });
  }
  const meta = lab.AGENTS.find((a) => a.slug === agent);
  return sendJson(res, 200, {
    agent, name: meta.name, kind: 'REFERENCE',
    score: meta.score, failed: meta.failed, runs: 9,
    generated: '2026-11-30T15:12:00Z',
    runs,
    note: 'Reference runs on a local replica. No real money moved.',
  });
};
