// POST /api/guard/pretrade — also accepts GET with query params.
// Body/query: token, side (buy|sell), priceUsd?, maxPremiumPct? (default 3),
// scenario? ('fresh' | 'stale' | 'frozen' — preview simulation override).
const { pretrade, parseBody, sendJson } = require('../_lib/guard');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, {});
  const input = req.method === 'GET' ? (req.query || {}) : parseBody(req);
  const { token, side, priceUsd, maxPremiumPct, scenario } = input;
  const out = await pretrade({ token, side, priceUsd, maxPremiumPct, scenario });
  if (out.error) return sendJson(res, out.status || 400, { error: out.error });
  return sendJson(res, 200, out.result);
};
