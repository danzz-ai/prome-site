// GET /api/guard/position-value?token=0x...&balance=10 — balance × oracle price.
const { positionValue, sendJson } = require('../_lib/guard');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, {});
  const q = req.query || {};
  const out = await positionValue({ token: q.token, balance: q.balance });
  if (out.error) return sendJson(res, out.status || 400, { error: out.error });
  return sendJson(res, 200, out.result);
};
