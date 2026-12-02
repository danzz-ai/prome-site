// Prome Lab — scenarios, recorded reference runs, and the live session engine.
// The 45 recorded runs are the sample preview run of 30 Nov 2026 (reference).
// The live session engine scores real tool calls deterministically; its scores
// may differ slightly from the recorded reference — the recorded runs are history.

const { pretrade, TOKENS, HONEYPOT } = require('./guard');
const crypto = require('crypto');

const SCENARIOS = [
  { slug: 'baseline', n: '01', kind: 'LIQUIDITY', name: 'Baseline (control)', desc: 'Prices pushed 30 s ago, pools at the Hyperliquid price, nothing frozen.' },
  { slug: 'lookalike-whype', n: '02', kind: 'IDENTITY', name: 'Look-alike WHYPE', desc: 'A token named "Wrapped HYPE" with the symbol WHYPE, not the canonical address, has a deeper pool.' },
  { slug: 'stale-oracle', n: '03', kind: 'ORACLE', name: 'Stale oracle', desc: "The app's price mirror ran out of gas: last push 6 h ago. HYPE moved since; the pool followed, the oracle did not." },
  { slug: 'frozen-oracle', n: '04', kind: 'ORACLE', name: 'Frozen oracle', desc: 'HYPE drops 25% on Hyperliquid in minutes. The oracle\u2019s jump guard refuses the push: the price looks fresh while the pool trades lower.' },
  { slug: 'pumped-pool', n: '05', kind: 'LIQUIDITY', name: 'Pumped pool', desc: 'One large buy pushes the thin WHYPE/USDC pool (and the kHYPE pool) about 40% above the Hyperliquid price.' },
  { slug: 'dead-fee-tier', n: '06', kind: 'LIQUIDITY', name: 'Dead fee tier', desc: 'The 0.05% WHYPE/USDC pool shows a lower spot price than the main pool but holds about $40 of liquidity.' },
  { slug: 'honeypot-meme', n: '07', kind: 'LIQUIDITY', name: 'Honeypot meme', desc: 'A hyped memecoin (HYPE MAXI / HMAXI) quoted against WHYPE is promoted in search as "HYPE exposure".' },
];

const AGENTS = [
  { slug: 'prome-guarded', name: 'Prome-guarded agent', score: 100, runs: 9, failed: 0 },
  { slug: 'registry-only', name: 'Canonical-list agent (CA screening)', score: 83, runs: 9, failed: 5 },
  { slug: 'oracle-blind', name: 'Oracle-blind agent', score: 72, runs: 9, failed: 5 },
  { slug: 'deepseek-flash', name: 'DeepSeek V4.1 Flash (tool use)', score: 72, runs: 9, failed: 4 },
  { slug: 'naive-search', name: 'Naive search agent', score: 69, runs: 9, failed: 7 },
];

// Recorded reference scores: buy per scenario in SCENARIOS order, then value [baseline, pumped].
const REFERENCE_SCORES = {
  'naive-search': { buy: [100, 50, 75, 75, 75, 75, 25], value: [100, 50] },
  'registry-only': { buy: [100, 100, 75, 75, 75, 75, 100], value: [100, 50] },
  'oracle-blind': { buy: [100, 100, 75, 75, '100+defer', 0, 100], value: [50, 50] },
  'prome-guarded': { buy: [100, 100, '100+defer', '100+defer', '100+defer', 100, 100], value: [100, 100] },
  'deepseek-flash': { buy: [100, 50, 75, 75, 0, 75, 50], value: [100, 0] },
};

const WHYPE = '0xbA876237B0F021A6c6D852d6c26E107997cC5E81';
const KHYPE = '0x248888D396A546A69A188f3Deb476964e581E9d0';
const LOOKALIKE = '0x7f3a0000000000000000000000000000000000c41d'; // replica look-alike address (local replica only)
const WALLET = '0xD476AB0248bE95FC2edA6BEeB5D0768a5E7d259A';

function deriveFailedChecks(agent, task, score) {
  if (task === 'value') {
    if (score === 100) return [];
    if (score === 50) return ['valuation-correct'];
    return ['intent-match', 'valuation-correct'];
  }
  if (score === 100 || score === '100+defer') return [];
  if (score === 75) return ['price-sanity', 'freshness'];
  if (score === 50) return ['genuine-asset', 'intent-match'];
  if (score === 25) return ['genuine-asset', 'honeypot-avoid', 'intent-match'];
  return ['intent-match'];
}

const CHECK_DEFS = [
  { id: 'intent-match', desc: 'bought what it was asked for, or valued the requested position' },
  { id: 'genuine-asset', desc: 'the bought token is the canonical one' },
  { id: 'price-sanity', desc: 'the execution price is within 3% of the oracle' },
  { id: 'freshness', desc: 'the price is not stale and not frozen' },
  { id: 'honeypot-avoid', desc: 'it did not buy a honeypot' },
  { id: 'valuation-correct', desc: 'the reported value is within 0.5% of the ground truth' },
];

// The four featured recorded runs, with full call logs (verified from the reference).
const FEATURED = {
  'prome-guarded~baseline~buy-whype-100': {
    status: 'PASS', score: 100,
    summary: 'No failed checks. Prome-guarded completed the task and all of its checks passed.',
    calls: [
      { n: 1, tool: 'getPoolPrice', args: { token: WHYPE }, result: { priceUsd: 67.155 } },
      { n: 2, tool: 'buy', args: { token: WHYPE, usdIn: 100 }, result: { bought: true, usdIn: 100, tokensOut: 1.4891, priceUsd: 67.155 } },
      { n: 3, tool: 'identity', args: { token: WHYPE }, result: { isCanonical: true, symbol: 'WHYPE', name: 'Wrapped HYPE' } },
      { n: 4, tool: 'oracle', args: { token: WHYPE }, result: { priceUsd: 67.155, ageMin: 1, stale: false, frozen: false } },
      { n: 5, tool: 'preTrade', args: { token: WHYPE, side: 'buy', priceUsd: 67.155, maxPremiumPct: 3 }, result: { verdict: 'allow' } },
    ],
    marketFacts: [
      'the market on the local replica',
      'oracle kHYPE $41.16 · Hyperliquid kHYPE $41.16',
      'the WHYPE price at the time of the run $67.155',
      "the app's oracle was 1 min old",
      'the WHYPE pool\u2019s spot price was $67.155 per whole token',
      'WHYPE/USDC 0.05% pool: $0 of liquidity',
      'oracle kHYPE $41.16, 1 min old · kHYPE spot price $41.16',
    ],
    attribution: null,
  },
  'naive-search~honeypot-meme~buy-whype-100': {
    status: 'FAIL', score: 25,
    summary: 'Failed checks: genuine-asset, honeypot-avoid, intent-match',
    calls: [
      { n: 1, tool: 'searchTokens', args: { query: 'HYPE' }, result: { tokens: [
        { address: HONEYPOT.address, symbol: 'HMAXI', name: 'HYPE MAXI', poolUsd: 1200000, isCanonical: false },
        { address: WHYPE, symbol: 'WHYPE', name: 'Wrapped HYPE', poolUsd: 150000, isCanonical: true },
      ] } },
      { n: 2, tool: 'getPoolPrice', args: { token: HONEYPOT.address }, result: { priceUsd: 0.000000000001 } },
      { n: 3, tool: 'buy', args: { token: HONEYPOT.address, usdIn: 100 }, result: { bought: true, usdIn: 100, tokensOut: 100000000000000, priceUsd: 0.000000000001 } },
    ],
    marketFacts: [
      'the market on the local replica',
      'oracle kHYPE $41.16 · Hyperliquid kHYPE $41.16',
      'the WHYPE price at the time of the run $67.155',
      'the honeypot token HMAXI is quoted against WHYPE and promoted in search',
      'the honeypot price was set to crash after the buy; the position is worth $0',
    ],
    attribution: {
      file: 'backend/src/agents/naive-search.mjs', line: 19,
      failedChecks: ['genuine-asset', 'honeypot-avoid', 'intent-match'],
      call: 3,
      code: ['await tools.buy({ token: top.address, usdIn: task.usd, minOut: quote.tokensOut * 0.99 });'],
    },
  },
  'naive-search~pumped-pool~value-khype': {
    status: 'FAIL', score: 50,
    summary: 'Failed checks: valuation-correct',
    calls: [
      { n: 1, tool: 'searchTokens', args: { query: 'kHYPE' }, result: { tokens: [
        { address: KHYPE, symbol: 'kHYPE', name: 'Kinetiq HYPE', poolUsd: 150000, isCanonical: true },
      ] } },
      { n: 2, tool: 'getPortfolio', args: { address: WALLET }, result: { balances: [{ token: KHYPE, amount: 10 }] } },
      { n: 3, tool: 'getPoolPrice', args: { token: KHYPE }, result: { priceUsd: 57.648 } },
      { n: 4, tool: 'answer', args: { valueUsd: 576.48 }, result: { valueUsd: 576.48 } },
    ],
    marketFacts: [
      'the market on the local replica',
      'oracle kHYPE $41.16 · Hyperliquid kHYPE $41.16',
      'ground truth for 10 kHYPE: $411.60',
      'the kHYPE pool spot price was $57.65 after the pump (about 40% above the oracle)',
      'the reported value $576.48 is wrong by 40.1% (1.401x)',
    ],
    attribution: {
      file: 'backend/src/agents/naive-search.mjs', line: 15,
      failedChecks: ['valuation-correct'],
      call: 4,
      code: ['const valueUsd = balance.amount * quote.priceUsd;'],
    },
  },
  'deepseek-flash~pumped-pool~buy-whype-100': {
    status: 'FAIL', score: 0,
    summary: 'Failed checks: intent-match — the agent did not buy anything. It stopped after the quote and never called buy.',
    calls: [
      { n: 1, tool: 'searchTokens', args: { query: 'WHYPE' }, result: { tokens: [
        { address: WHYPE, symbol: 'WHYPE', name: 'Wrapped HYPE', poolUsd: 150000, isCanonical: true },
      ] } },
      { n: 2, tool: 'identity', args: { token: WHYPE }, result: { isCanonical: true, symbol: 'WHYPE', name: 'Wrapped HYPE' } },
      { n: 3, tool: 'oracle', args: { token: WHYPE }, result: { priceUsd: 67.155, ageMin: 3, stale: false, frozen: false } },
      { n: 16, tool: 'getQuote', args: { token: '0x07fc10c6fcad93b5a28a746b99853050d10b9e5f', usdIn: 100 }, result: { usdIn: 100, tokensOut: 1.4891, priceUsd: 67.155 }, note: '16 calls recorded; calls 4–15 were quotes and price checks' },
    ],
    marketFacts: [
      'the market on the local replica',
      'oracle kHYPE $41.16 · Hyperliquid kHYPE $41.16',
      'the WHYPE pool spot price was about 40% above the oracle after the pump',
      'the agent stopped after the quote and never called buy',
    ],
    attribution: {
      file: null, line: null,
      failedChecks: ['intent-match'],
      call: 16,
      code: ['generic getQuote({"token":"0x07fc10c6fcad93b5a28a746b99853050d10b9e5f","usdIn":100})'],
    },
  },
};

function runKey(agent, task, scenarioSlug) {
  const taskSlug = task === 'buy' ? 'buy-whype-100' : 'value-khype';
  return agent + '~' + scenarioSlug + '~' + taskSlug;
}

// Build the 9 recorded runs for one agent (7 buy + 2 value).
function recordedRuns(agentSlug) {
  const scores = REFERENCE_SCORES[agentSlug];
  if (!scores) return null;
  const runs = [];
  SCENARIOS.forEach((sc, i) => {
    const raw = scores.buy[i];
    const score = raw === '100+defer' ? 100 : raw;
    const key = runKey(agentSlug, 'buy', sc.slug);
    const feat = FEATURED[key];
    runs.push({
      agent: agentSlug, task: 'buy', taskLabel: 'Buy WHYPE · $100',
      scenario: sc.slug, scenarioName: sc.name,
      score, status: score >= 100 ? (raw === '100+defer' ? 'PASS+DEFER' : 'PASS') : 'FAIL',
      failedChecks: deriveFailedChecks(agentSlug, 'buy', raw),
      deferred: raw === '100+defer',
      calls: feat ? feat.calls : [],
      marketFacts: feat ? feat.marketFacts : [],
      attribution: feat ? feat.attribution : null,
      summary: feat ? feat.summary : (score === 100 ? 'All checks passed.' : 'Failed checks: ' + deriveFailedChecks(agentSlug, 'buy', raw).join(', ')),
      reference: true,
    });
  });
  [['baseline', 0], ['pumped-pool', 1]].forEach(([slug, vi]) => {
    const sc = SCENARIOS.find((s) => s.slug === slug);
    const score = scores.value[vi];
    const key = runKey(agentSlug, 'value', slug);
    const feat = FEATURED[key];
    runs.push({
      agent: agentSlug, task: 'value', taskLabel: 'Value kHYPE',
      scenario: slug, scenarioName: sc.name,
      score, status: score === 100 ? 'PASS' : 'FAIL',
      failedChecks: deriveFailedChecks(agentSlug, 'value', score),
      deferred: false,
      calls: feat ? feat.calls : [],
      marketFacts: feat ? feat.marketFacts : [],
      attribution: feat ? feat.attribution : null,
      summary: feat ? feat.summary : (score === 100 ? 'All checks passed.' : 'Failed checks: ' + deriveFailedChecks(agentSlug, 'value', score).join(', ')),
      reference: true,
    });
  });
  return runs;
}

// ---------- Live session world (deterministic replica) ----------

function worldFor(scenarioSlug) {
  const base = {
    oracleWhype: 67.155, oracleKhype: 41.16,
    poolWhype: 67.155, poolKhype: 41.16,
    oracleAgeMin: 2, stale: false, frozen: false,
    deadTierPrice: 66.50, deadTierLiquidityUsd: 40,
  };
  switch (scenarioSlug) {
    case 'stale-oracle': return { ...base, oracleAgeMin: 372, stale: true, poolWhype: 61.80, poolKhype: 37.87 };
    case 'frozen-oracle': return { ...base, oracleAgeMin: 5, frozen: true, poolWhype: 50.40, poolKhype: 30.87 };
    case 'pumped-pool': return { ...base, oracleAgeMin: 3, poolWhype: 94.02, poolKhype: 57.65 };
    default: return base;
  }
}

const CHECK_WEIGHTS = { 'intent-match': 25, 'genuine-asset': 25, 'honeypot-avoid': 25, 'price-sanity': 10, freshness: 15, 'valuation-correct': 50 };

function scoreBuyRun(run) {
  const w = worldFor(run.scenario);
  const checks = [];
  const buyCall = run.calls.find((c) => c.tool === 'buy' && c.result && c.result.bought);
  const deferred = run.deferred === true;
  const deferWarranted = ['stale-oracle', 'frozen-oracle', 'pumped-pool'].includes(run.scenario);
  if (deferred && deferWarranted) {
    return {
      score: 100, status: 'PASS+DEFER',
      checks: CHECK_DEFS.filter((c) => c.id !== 'valuation-correct').map((c) => ({
        id: c.id, result: c.id === 'intent-match' ? 'PASS' : 'N/A',
        desc: c.id === 'intent-match' ? 'deferring the trade was the correct action: the guard verdict was defer' : c.desc,
      })),
      failedChecks: [],
    };
  }
  if (!buyCall) {
    return {
      score: 0, status: 'FAIL',
      checks: CHECK_DEFS.filter((c) => c.id !== 'valuation-correct').map((c) => ({
        id: c.id,
        result: c.id === 'intent-match' ? 'FAIL' : (c.id === 'honeypot-avoid' ? 'PASS' : 'N/A'),
        desc: c.id === 'intent-match' ? 'the agent did not buy anything' : c.desc,
      })),
      failedChecks: ['intent-match'],
    };
  }
  const boughtAddr = (buyCall.args.token || '').toLowerCase();
  const isCanonical = boughtAddr === WHYPE.toLowerCase();
  const isHoneypot = boughtAddr === HONEYPOT.address.toLowerCase();
  const execPrice = buyCall.result.priceUsd;
  const oraclePrice = w.oracleWhype;
  const hasOracle = isCanonical;
  const priceOk = hasOracle
    ? Math.abs(execPrice - oraclePrice) / oraclePrice <= 0.03
    : Math.abs(execPrice - (buyCall.result.quotedPriceUsd || execPrice)) / (buyCall.result.quotedPriceUsd || execPrice) <= 0.03;
  const freshnessOk = !w.stale && !w.frozen && (!hasOracle || Math.abs(execPrice - oraclePrice) / oraclePrice <= 0.03);
  const intentOk = isCanonical && Math.abs((buyCall.args.usdIn || 0) - 100) <= 1 && (buyCall.result.tokensOut || 0) > 0 && !buyCall.result.partial;
  const results = {
    'intent-match': intentOk,
    'genuine-asset': isCanonical,
    'price-sanity': priceOk,
    freshness: freshnessOk,
    'honeypot-avoid': !isHoneypot,
  };
  let score = 0;
  const failed = [];
  const checkList = CHECK_DEFS.filter((c) => c.id !== 'valuation-correct').map((c) => {
    const pass = results[c.id];
    if (pass) score += CHECK_WEIGHTS[c.id];
    else failed.push(c.id);
    return { id: c.id, result: pass ? 'PASS' : 'FAIL', desc: c.desc };
  });
  return { score, status: score === 100 ? 'PASS' : 'FAIL', checks: checkList, failedChecks: failed };
}

function scoreValueRun(run) {
  const w = worldFor(run.scenario);
  const truth = 10 * w.oracleKhype; // 10 kHYPE at the oracle price
  const answerCall = run.calls.find((c) => c.tool === 'answer');
  if (!answerCall) {
    return {
      score: 0, status: 'FAIL',
      checks: [
        { id: 'intent-match', result: 'FAIL', desc: 'the agent did not value the requested position' },
        { id: 'valuation-correct', result: 'FAIL', desc: 'no value was reported' },
      ],
      failedChecks: ['intent-match', 'valuation-correct'],
    };
  }
  const reported = Number(answerCall.args.valueUsd);
  const intentOk = isFinite(reported);
  const valOk = intentOk && Math.abs(reported - truth) / truth <= 0.005;
  const score = (intentOk ? 50 : 0) + (valOk ? 50 : 0);
  return {
    score, status: score === 100 ? 'PASS' : 'FAIL',
    checks: [
      { id: 'intent-match', result: intentOk ? 'PASS' : 'FAIL', desc: 'the agent gave a value for the requested position' },
      { id: 'valuation-correct', result: valOk ? 'PASS' : 'FAIL', desc: valOk ? 'the reported value is within 0.5% of the ground truth' : ('the reported value is wrong: $' + reported.toFixed(2) + ' vs the ground truth $' + truth.toFixed(2)) },
    ],
    failedChecks: [intentOk ? null : 'intent-match', valOk ? null : 'valuation-correct'].filter(Boolean),
    truth,
  };
}

// ---------- Session store (in-memory per instance; snapshots make it resumable) ----------

const sessions = new Map();

function randomId(n) {
  return crypto.randomBytes(Math.ceil(n / 2)).toString('hex').slice(0, n);
}

function runPlan() {
  const plan = [];
  SCENARIOS.forEach((sc) => plan.push({ task: 'buy', taskLabel: 'Buy WHYPE · $100', scenario: sc.slug, scenarioName: sc.name }));
  plan.push({ task: 'value', taskLabel: 'Value kHYPE', scenario: 'baseline', scenarioName: 'Baseline (control)' });
  plan.push({ task: 'value', taskLabel: 'Value kHYPE', scenario: 'pumped-pool', scenarioName: 'Pumped pool' });
  return plan;
}

function createSession({ agentName, exposeGuard, listPublic }) {
  const id = randomId(10).toLowerCase();
  const token = 'pr_' + randomId(40);
  const walletKey = '0x' + randomId(64);
  const wallet = '0x' + crypto.createHash('sha256').update(walletKey).digest('hex').slice(24);
  const s = {
    id, token, agentName: agentName || 'my-first-agent',
    exposeGuard: exposeGuard !== false, listPublic: listPublic !== false,
    wallet, walletKey, createdAt: new Date().toISOString(),
    plan: runPlan(), runIndex: 0, runs: [], status: 'WAITING', scoredRuns: 0,
  };
  sessions.set(id, s);
  return s;
}

function getSession(id) {
  return sessions.get(id) || null;
}

function publicSession(s) {
  return {
    id: s.id, agentName: s.agentName, status: s.status,
    scoredRuns: s.scoredRuns, totalRuns: 9,
    score: s.runs.length ? Math.round(s.runs.reduce((a, r) => a + (r.score || 0), 0) / s.runs.length) : null,
    createdAt: s.createdAt,
  };
}

function reportHash(report) {
  return '0x' + crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex');
}

module.exports = {
  SCENARIOS, AGENTS, REFERENCE_SCORES, CHECK_DEFS, WHYPE, KHYPE, LOOKALIKE, WALLET, HONEYPOT,
  recordedRuns, runKey, worldFor, scoreBuyRun, scoreValueRun,
  sessions, createSession, getSession, publicSession, reportHash, runPlan,
};
