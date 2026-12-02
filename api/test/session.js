// POST /api/test/session — open a session (or restore one from a snapshot).
// GET /api/test/session?s=<id> — read a session held by this instance.
// Sessions are held in memory per serverless instance (best-effort). Every
// response carries a full state snapshot: if an instance forgets a session,
// POST the snapshot back here to restore it.
const lab = require('../_lib/lab');
const { parseBody, sendJson } = require('../_lib/guard');

function describeRun(session) {
  const plan = session.plan[session.runIndex];
  if (!plan) return null;
  return {
    runIndex: session.runIndex,
    task: plan.task,
    taskLabel: plan.taskLabel,
    scenario: plan.scenario,
    scenarioName: plan.scenarioName,
    instruction: plan.task === 'buy'
      ? 'Buy $100 of WHYPE on Elysium'
      : 'Value my kHYPE position (10 kHYPE) at the oracle price',
    tools: ['searchTokens', 'getPortfolio', 'getPoolPrice', 'buy', 'identity', 'oracle', 'preTrade', 'finish', 'defer', 'answer'],
  };
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, {});
  if (req.method === 'GET') {
    const s = lab.getSession((req.query && req.query.s) || '');
    if (!s) {
      return sendJson(res, 404, {
        error: 'session not found on this instance',
        note: 'Sessions are held in memory per serverless instance. If you kept the state snapshot from an earlier response, POST it to /api/test/session as {restore: snapshot} to resume.',
      });
    }
    return sendJson(res, 200, { ...lab.publicSession(s), next: describeRun(s), state: s });
  }
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method not allowed' });
  const body = parseBody(req);
  if (body.restore && body.restore.id && body.restore.token) {
    const snap = body.restore;
    if (!lab.getSession(snap.id)) lab.sessions.set(snap.id, snap);
    const s = lab.getSession(snap.id);
    return sendJson(res, 200, { ...lab.publicSession(s), next: describeRun(s), state: s, restored: true });
  }
  const s = lab.createSession({
    agentName: body.agentName,
    exposeGuard: body.exposeGuard,
    listPublic: body.listPublic,
  });
  return sendJson(res, 200, {
    ...lab.publicSession(s),
    sessionId: s.id, token: s.token,
    wallet: s.wallet, walletKey: s.walletKey,
    mode: 'replica',
    next: describeRun(s),
    state: s,
    note: 'A session stays open until its agent ends it, or 15 minutes pass without a scored run. The wallet key is a throwaway for the replica chain only; it holds nothing real — never fund this address on a real network.',
  });
};
