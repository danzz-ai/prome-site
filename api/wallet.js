// GET /api/wallet?address=0x... — read-only wallet check on Elysium (chain 99901).
// No signature, no transaction, no network switch. Reads native HYPE balance
// plus the canonical ERC-20 balances via the Elysium RPC. Only canonical
// tokens are checked: without an indexer, other tokens a wallet holds cannot
// be enumerated, and that limit is stated in the response.
const { isAddress, TOKENS, getPrices, rpcCall, sendJson } = require('./_lib/guard');

const BALANCE_OF = '0x70a08231';

function hexToBigInt(hex) {
  if (!hex || hex === '0x') return 0n;
  try { return BigInt(hex); } catch (_) { return 0n; }
}

function formatUnits(value, decimals) {
  const base = 10n ** BigInt(decimals);
  const whole = value / base;
  const frac = value % base;
  const fracStr = frac.toString().padStart(decimals, '0').replace(/0+$/, '');
  return fracStr ? whole.toString() + '.' + fracStr : whole.toString();
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, {});
  const address = (req.query && req.query.address || '').trim();
  if (!isAddress(address)) {
    return sendJson(res, 400, { error: 'address is required: a valid 0x Elysium address' });
  }
  const addr = address.toLowerCase();
  try {
    const prices = await getPrices();
    const [nativeHex, ...balHexes] = await Promise.all([
      rpcCall('eth_getBalance', [addr, 'latest']),
      ...TOKENS.filter((t) => t.address).map((t) =>
        rpcCall('eth_call', [{ to: t.address, data: BALANCE_OF + '000000000000000000000000' + addr.slice(2) }, 'latest'])
          .catch(() => '0x0')),
    ]);
    const holdings = [];
    let totalUsd = 0;
    const nativeBal = hexToBigInt(nativeHex);
    const nativeAmount = Number(formatUnits(nativeBal, 18));
    const nativeValue = nativeAmount * prices.HYPE;
    totalUsd += nativeValue;
    holdings.push({
      token: null, symbol: 'HYPE', name: 'HYPE (native gas token)', status: 'CANONICAL',
      balance: formatUnits(nativeBal, 18), balanceRaw: nativeHex,
      oraclePrice: prices.HYPE, valueUsd: nativeValue,
      note: 'Native HYPE, not a token contract.',
    });
    let i = 0;
    for (const t of TOKENS.filter((x) => x.address)) {
      const raw = hexToBigInt(balHexes[i]); i += 1;
      const amount = Number(formatUnits(raw, t.decimals));
      const price = prices[t.symbol];
      const value = amount * price;
      totalUsd += value;
      holdings.push({
        token: t.address, symbol: t.symbol, name: t.name, status: 'CANONICAL',
        balance: formatUnits(raw, t.decimals), balanceRaw: balHexes[i - 1],
        oraclePrice: price, valueUsd: value,
        note: t.symbol === 'USDC' ? 'Pegged to $1.' : 'Oracle price (' + t.oracle + ').',
      });
    }
    return sendJson(res, 200, {
      address: addr, chainId: 99901, source: 'onchain',
      totalValueUsd: totalUsd,
      tokensHeld: holdings.filter((h) => Number(h.balance) > 0).length,
      lookAlikes: 0, unknown: 0,
      holdings,
      limits: 'Only canonical tokens are checked. Without an indexer, other tokens this wallet holds are not enumerated: a look-alike or unknown token would not appear here. Use the guard to check any single address before trusting it.',
      priceSource: prices.source,
    });
  } catch (e) {
    return sendJson(res, 502, { error: 'Elysium RPC unreachable: ' + (e.message || 'unknown error') });
  }
};
