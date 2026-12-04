// GET /api/guard/tokens — the canonical token list for Elysium (chain 99901).
const { TOKENS, ELYSIUM_CHAIN_ID, sendJson } = require('../_lib/guard');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, {});
  return sendJson(res, 200, {
    chainId: ELYSIUM_CHAIN_ID,
    tokens: TOKENS.map((t) => ({
      symbol: t.symbol, name: t.name, address: t.address,
      decimals: t.decimals, oracle: t.oracle,
    })),
    note: 'Any other address is blocked, whatever its name or symbol. $PROME is not a canonical trading token, so it is not on this list.',
  });
};
