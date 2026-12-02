// GET /api/test/board — the public board: reference runs + listed live sessions.
const lab = require('../_lib/lab');
const { sendJson } = require('../_lib/guard');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, {});
  const listed = [...lab.sessions.values()]
    .filter((s) => s.listPublic)
    .map((s) => lab.publicSession(s));
  return sendJson(res, 200, {
    reference: lab.AGENTS.map((a) => ({
      agent: a.slug, name: a.name, kind: 'REFERENCE',
      score: a.score, runs: a.runs, failed: a.failed,
    })),
    sessions: listed,
    note: 'Reference runs were generated 2026-11-30 15:12 UTC on the local replica. Live sessions on this board are best-effort: they are held in memory per serverless instance.',
  });
};
