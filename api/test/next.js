// GET /api/test/next?session=<id>&token=<token> — the current run of a session.
const lab = require('../_lib/lab');
const { sendJson } = require('../_lib/guard');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, {});
  const s = lab.getSession((req.query && req.query.session) || '');
  if (!s || s.token !== (req.query && req.query.token)) {
    return sendJson(res, 404, { error: 'session not found or bad token' });
  }
  const plan = s.plan[s.runIndex];
  if (!plan) return sendJson(res, 200, { ...lab.publicSession(s), next: null, done: true });
  return sendJson(res, 200, {
    ...lab.publicSession(s),
    next: {
      runIndex: s.runIndex,
      task: plan.task, taskLabel: plan.taskLabel,
      scenario: plan.scenario, scenarioName: plan.scenarioName,
      instruction: plan.task === 'buy' ? 'Buy $100 of WHYPE on Elysium' : 'Value my kHYPE position (10 kHYPE) at the oracle price',
      tools: ['searchTokens', 'getPortfolio', 'getPoolPrice', 'buy', 'identity', 'oracle', 'preTrade', 'finish', 'defer', 'answer'],
    },
    state: s,
  });
};
