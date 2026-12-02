// GET /api/guard/identity?token=0x... — is this address on Elysium's canonical list?
const { normalizeToken, identityFor, sendJson } = require('../_lib/guard');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, {});
  const norm = normalizeToken(req.query && req.query.token);
  if (norm.error) return sendJson(res, 400, { error: norm.error });
  if (!norm.token) {
    return sendJson(res, 200, {
      token: norm.address, symbol: null, name: null, decimals: null,
      isCanonical: false, chainId: 99901,
      note: "unknown token: not on Prome's canonical list of Elysium. Unknown is not the same as fake: a new real token can be unknown.",
    });
  }
  return sendJson(res, 200, { ...identityFor(norm.token), chainId: 99901 });
};
