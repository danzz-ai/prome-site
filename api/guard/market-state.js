// GET /api/guard/market-state?token=0x... — oracle price, its age, stale and frozen.
const { normalizeToken, marketStateFor, sendJson } = require('../_lib/guard');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, {});
  const norm = normalizeToken(req.query && req.query.token);
  if (norm.error) return sendJson(res, 400, { error: norm.error });
  if (!norm.token) {
    return sendJson(res, 200, {
      token: norm.address, symbol: null, priceUsd: null, ageMin: null,
      stale: false, frozen: false, source: 'none', chainId: 99901,
      note: 'no oracle market for this address: it is not on the canonical list.',
    });
  }
  const state = await marketStateFor(norm.token, req.query && req.query.scenario);
  return sendJson(res, 200, { ...state, chainId: 99901 });
};
