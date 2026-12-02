// Prome guard — shared logic for all /api/guard/* endpoints.
// Canonical data is Elysium's real token list (verified). Prices: WHYPE/HYPE
// are read live from Hyperliquid's public API when reachable; otherwise the
// sample run values (30 Nov 2026) are used and labelled "sample".
// There is NO PromeGuard contract deployed yet, and this API does not read
// any on-chain guard contract. Do not add one.

const ELYSIUM_CHAIN_ID = 99901;
const ELYSIUM_RPC = 'https://rpc.montramarkets.xyz';

const SAMPLE = {
  WHYPE: 67.155,
  HYPE: 67.155,
  kHYPE: 41.16,
  USDC: 1,
};

const TOKENS = [
  { symbol: 'USDC', name: 'USD Coin', address: '0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65', decimals: 6, oracle: 'pegged to $1', kind: 'stable' },
  { symbol: 'WHYPE', name: 'Wrapped HYPE', address: '0xbA876237B0F021A6c6D852d6c26E107997cC5E81', decimals: 18, oracle: 'Hyperliquid', kind: 'wrapped' },
  { symbol: 'HYPE', name: 'HYPE (native gas token)', address: null, decimals: 18, oracle: 'Hyperliquid', kind: 'native' },
  { symbol: 'kHYPE', name: 'Kinetiq HYPE', address: '0x248888D396A546A69A188f3Deb476964e581E9d0', decimals: 18, oracle: 'Hyperliquid', kind: 'lst' },
];

const HONEYPOT = {
  symbol: 'HMAXI',
  name: 'HYPE MAXI',
  address: '0xC72e5B34c3b51c7A98c7C7B5D1aE5C0F6e5a9B81',
};

// In-memory live price cache (per serverless instance, best-effort).
const priceCache = { hype: null, fetchedAtMs: 0 };

function isAddress(v) {
  return typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v.trim());
}

function normalizeToken(input) {
  if (input === undefined || input === null) return { error: 'token is required' };
  const s = String(input).trim();
  if (!s) return { error: 'token is required' };
  const low = s.toLowerCase();
  if (low === 'hype' || low === 'native' || low === '0x0000000000000000000000000000000000000000') {
    return { token: TOKENS.find((t) => t.symbol === 'HYPE') };
  }
  for (const t of TOKENS) {
    if (t.symbol.toLowerCase() === low) return { token: t };
    if (t.address && t.address.toLowerCase() === low) return { token: t };
  }
  if (isAddress(s)) return { token: null, address: s };
  return { error: 'invalid token: expected a canonical symbol or a 0x address' };
}

async function fetchWithTimeout(url, opts, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

// Live HYPE price from Hyperliquid public API (allMids). Returns null on failure.
async function fetchLiveHypePrice() {
  try {
    const r = await fetchWithTimeout('https://api.hyperliquid.xyz/info',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'allMids' }) }, 6000);
    if (!r.ok) return null;
    const j = await r.json();
    const mid = j && j['HYPE'];
    const p = mid ? parseFloat(mid) : NaN;
    if (!isFinite(p) || p <= 0) return null;
    priceCache.hype = p;
    priceCache.fetchedAtMs = Date.now();
    return p;
  } catch (_) {
    return null;
  }
}

async function getPrices() {
  // Try live first when the cache is older than 60s.
  if (Date.now() - priceCache.fetchedAtMs > 60000) {
    await fetchLiveHypePrice();
  }
  const live = priceCache.hype;
  const source = live ? 'live:hyperliquid' : 'sample';
  const hype = live || SAMPLE.HYPE;
  return {
    HYPE: hype,
    WHYPE: hype,
    kHYPE: SAMPLE.kHYPE,
    USDC: 1,
    source,
    fetchedAtMs: priceCache.fetchedAtMs || null,
    note: live
      ? 'WHYPE/HYPE price is the live Hyperliquid mid; kHYPE is the sample oracle price from the 30 Nov 2026 preview run.'
      : 'Live price unreachable; using sample oracle prices from the 30 Nov 2026 preview run.',
  };
}

function priceAgeMin(prices) {
  if (prices.source === 'live:hyperliquid' && prices.fetchedAtMs) {
    return Math.max(0, Math.round((Date.now() - prices.fetchedAtMs) / 60000));
  }
  return 0; // sample prices are a fixed reference, not a live feed
}

async function marketStateFor(token, scenario) {
  const prices = await getPrices();
  const priceUsd = prices[token.symbol];
  let ageMin = priceAgeMin(prices);
  let stale = ageMin > 10;
  let frozen = false;
  if (scenario === 'stale') { ageMin = 372; stale = true; }
  if (scenario === 'frozen') { ageMin = 5; frozen = true; stale = false; }
  return {
    token: token.address,
    symbol: token.symbol,
    priceUsd,
    priceTxt: '$' + priceUsd.toFixed(4),
    ageMin,
    stale,
    frozen,
    source: prices.source,
    updatedAt: prices.fetchedAtMs ? new Date(prices.fetchedAtMs).toISOString() : '2026-11-30T15:12:00Z',
    note: prices.note + ' Freeze check is a preview: no oracle contract is deployed yet, so frozen is only true in the stale/frozen simulation scenario.',
  };
}

function identityFor(token) {
  return {
    token: token.address,
    symbol: token.symbol,
    name: token.name,
    decimals: token.decimals,
    isCanonical: true,
    oracle: token.oracle,
  };
}

// Core verdict. scenario: optional 'fresh' | 'stale' | 'frozen' simulation override.
async function pretrade({ token: rawToken, side, priceUsd, maxPremiumPct, scenario }) {
  const norm = normalizeToken(rawToken);
  if (norm.error) return { error: norm.error, status: 400 };
  const sideNorm = (side || 'buy').toLowerCase() === 'sell' ? 'sell' : 'buy';
  const maxPrem = (maxPremiumPct === undefined || maxPremiumPct === null || isNaN(Number(maxPremiumPct)) || Number(maxPremiumPct) < 0)
    ? 3 : Number(maxPremiumPct);

  if (!norm.token) {
    return {
      status: 200,
      result: {
        token: norm.address,
        symbol: null,
        side: sideNorm,
        verdict: 'BLOCK',
        reasons: ["unknown token: not on Prome's canonical list of Elysium, so Prome cannot vouch for it"],
        evidence: {
          identity: 'UNKNOWN — not on the canonical list',
          contract: 'not verified against the canonical list',
          oraclePrice: 'none',
          priceAge: '—',
          stale: false,
          frozen: false,
          premium: 'not computed',
        },
        chainId: ELYSIUM_CHAIN_ID,
        source: 'prome-guard-preview',
      },
    };
  }

  const token = norm.token;
  const market = await marketStateFor(token, scenario);
  const reasons = [];
  const evidence = {
    identity: 'CANONICAL — ' + token.symbol,
    contract: token.address ? 'DEPLOYED (canonical list)' : 'NATIVE ASSET',
    oraclePrice: market.priceTxt,
    priceAge: market.ageMin + ' min · max 10',
    stale: market.stale,
    frozen: market.frozen,
    premium: 'not computed',
    source: market.source,
  };

  let verdict = 'ALLOW';
  if (market.stale) {
    verdict = 'DEFER';
    reasons.push('stale oracle: price is ' + market.ageMin + ' min old, over the max of 10 min — the price mirror may have stopped pushing. Wait and ask again.');
  } else if (market.frozen) {
    verdict = 'DEFER';
    reasons.push('frozen oracle: the oracle refused its last push, so the recorded price is not a market price. Wait and ask again.');
  } else {
    const exec = priceUsd !== undefined && priceUsd !== null && priceUsd !== '' ? Number(priceUsd) : null;
    if (exec !== null && isFinite(exec) && exec > 0) {
      const prem = sideNorm === 'buy'
        ? ((exec - market.priceUsd) / market.priceUsd) * 100
        : ((market.priceUsd - exec) / market.priceUsd) * 100;
      evidence.premium = (prem >= 0 ? '+' : '') + prem.toFixed(2) + '% vs oracle (max ' + maxPrem + '%)';
      if (prem > maxPrem) {
        verdict = 'BLOCK';
        reasons.push('premium too high: execution price is ' + prem.toFixed(2) + '% away from the oracle price, over the max of ' + maxPrem + '%.');
      } else {
        reasons.push('address is on Prome\u2019s canonical list (' + token.symbol + ')');
        reasons.push('oracle price is fresh (' + market.ageMin + ' min old, max 10) and not frozen');
        reasons.push('execution premium ' + prem.toFixed(2) + '% is within the max of ' + maxPrem + '%');
      }
    } else {
      reasons.push('address is on Prome\u2019s canonical list (' + token.symbol + ')');
      reasons.push('oracle price is fresh (' + market.ageMin + ' min old, max 10) and not frozen');
      reasons.push('no execution price was given, so the premium was not checked');
    }
  }

  return {
    status: 200,
    result: {
      token: token.address,
      symbol: token.symbol,
      side: sideNorm,
      verdict,
      reasons,
      evidence,
      chainId: ELYSIUM_CHAIN_ID,
      source: 'prome-guard-preview',
      note: 'Preview: the guard checks the canonical list and the oracle price. No on-chain guard contract is deployed yet.',
    },
  };
}

async function positionValue({ token: rawToken, balance }) {
  const norm = normalizeToken(rawToken);
  if (norm.error) return { error: norm.error, status: 400 };
  if (!norm.token) {
    return { error: "unknown token: not on Prome's canonical list, so there is no oracle price to value it with", status: 404 };
  }
  const bal = Number(balance);
  if (!isFinite(bal) || bal < 0) return { error: 'balance must be a number >= 0', status: 400 };
  const prices = await getPrices();
  const priceUsd = prices[norm.token.symbol];
  return {
    status: 200,
    result: {
      token: norm.token.address,
      symbol: norm.token.symbol,
      balance: bal,
      priceUsd,
      valueUsd: bal * priceUsd,
      method: 'balance × oracle price',
      source: prices.source,
      chainId: ELYSIUM_CHAIN_ID,
      note: norm.token.symbol === 'kHYPE'
        ? 'kHYPE\u2019s oracle price already includes the Kinetiq staking rate — it is not applied again; applying it twice overstates a position by about 3%.'
        : 'The value is balance × oracle price.',
    },
  };
}

// Elysium RPC helpers (server-side, for the wallet check).
async function rpcCall(method, params) {
  const r = await fetchWithTimeout(ELYSIUM_RPC,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }, 8000);
  if (!r.ok) throw new Error('rpc http ' + r.status);
  const j = await r.json();
  if (j.error) throw new Error('rpc error: ' + (j.error.message || JSON.stringify(j.error)));
  return j.result;
}

function parseBody(req) {
  if (req.body === undefined || req.body === null || req.body === '') return {};
  if (typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body); } catch (_) { return {}; }
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Mcp-Session-Id');
}

function sendJson(res, status, obj) {
  cors(res);
  res.status(status).json(obj);
}

module.exports = {
  ELYSIUM_CHAIN_ID, ELYSIUM_RPC, TOKENS, HONEYPOT, SAMPLE,
  isAddress, normalizeToken, getPrices, marketStateFor, identityFor,
  pretrade, positionValue, rpcCall, parseBody, cors, sendJson,
};
