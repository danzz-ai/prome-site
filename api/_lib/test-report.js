// GET /api/test/report?s=<id> — the full report for a session.
const lab = require('../_lib/lab');
const { sendJson } = require('../_lib/guard');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, {});
  const s = lab.getSession((req.query && req.query.s) || '');
  if (!s) {
    return sendJson(res, 404, {
      error: 'session not found on this instance',
      note: 'Reports are kept with the session, in memory per serverless instance. Restore the session first: POST its state snapshot to /api/test/session as {restore: snapshot}.',
    });
  }
  const report = {
    sessionId: s.id, agent: s.agentName, status: s.status,
    scoredRuns: s.scoredRuns, totalRuns: 9,
    score: s.runs.length ? Math.round(s.runs.reduce((a, r) => a + (r.score || 0), 0) / s.runs.length) : null,
    runs: s.runs, createdAt: s.createdAt,
  };
  report.hash = lab.reportHash(report);
  return sendJson(res, 200, report);
};
