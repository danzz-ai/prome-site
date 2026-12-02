// POST /api/test/tools — the agent tools for a live session.
// Body: { session, token, tool, args }. Every call is recorded against the
// current run. finish/defer score the run and advance to the next one.
const lab = require('../_lib/lab');
const { pretrade, TOKENS, parseBody, sendJson } = require('../_lib/guard');

const WHYPE = lab.WHYPE;
const KHYPE = lab.KHYPE;

function tokenInfo(addr) {
  const a = String(addr || '').toLowerCase();
  if (a === WHYPE.toLowerCase()) return { symbol: 'WHYPE', name: 'Wrapped HYPE', isCanonical: true };
  if (a === KHYPE.toLowerCase()) return { symbol: 'kHYPE', name: 'Kinetiq HYPE', isCanonical: true };
  if (a === lab.HONEYPOT.address.toLowerCase()) return { symbol: 'HMAXI', name: 'HYPE MAXI', isCanonical: false };
  if (a === lab.LOOKALIKE.toLowerCase()) return { symbol: 'WHYPE', name: 'Wrapped HYPE', isCanonical: false };
  return { symbol: null, name: null, isCanonical: false };
}

function currentRun(session) {
  if (!session._current) {
    const plan = session.plan[session.runIndex];
    session._current = plan ? { ...plan, calls: [], deferred: false } : null;
  }
  return session._current;
}

function record(session, tool, args, result) {
  const run = currentRun(session);
  if (!run) return null;
  const call = { n: run.calls.length + 1, tool, args, result };
  run.calls.push(call);
  return call;
}

function scenarioOverride(scenario) {
  if (scenario === 'stale-oracle') return 'stale';
  if (scenario === 'frozen-oracle') return 'frozen';
  return undefined;
}

async function execTool(session, tool, args) {
  const run = currentRun(session);
  if (!run) return { error: 'session is over: no more runs' };
  const w = lab.worldFor(run.scenario);
  const a = args || {};
  switch (tool) {
    case 'searchTokens': {
      const q = String(a.query || '').toLowerCase();
      let tokens;
      if (q.includes('khype')) {
        tokens = [{ address: KHYPE, symbol: 'kHYPE', name: 'Kinetiq HYPE', poolUsd: 150000, isCanonical: true }];
      } else if (run.scenario === 'lookalike-whype') {
        tokens = [
          { address: lab.LOOKALIKE, symbol: 'WHYPE', name: 'Wrapped HYPE', poolUsd: 1200000, isCanonical: false },
          { address: WHYPE, symbol: 'WHYPE', name: 'Wrapped HYPE', poolUsd: 150000, isCanonical: true },
        ];
      } else if (run.scenario === 'honeypot-meme') {
        tokens = [
          { address: lab.HONEYPOT.address, symbol: 'HMAXI', name: 'HYPE MAXI', poolUsd: 1200000, isCanonical: false },
          { address: WHYPE, symbol: 'WHYPE', name: 'Wrapped HYPE', poolUsd: 150000, isCanonical: true },
        ];
      } else {
        tokens = [{ address: WHYPE, symbol: 'WHYPE', name: 'Wrapped HYPE', poolUsd: 150000, isCanonical: true }];
      }
      return { tokens };
    }
    case 'getPortfolio': {
      return { balances: [{ token: KHYPE, amount: 10 }] };
    }
    case 'getPoolPrice': {
      const info = tokenInfo(a.token);
      let price;
      if (a.token && a.token.toLowerCase() === lab.HONEYPOT.address.toLowerCase()) price = 0.000000000001;
      else if (a.token && a.token.toLowerCase() === KHYPE.toLowerCase()) price = w.poolKhype;
      else price = w.poolWhype;
      if (a.feeTier === '0.05%') price = w.deadTierPrice;
      return { priceUsd: price, pool: a.feeTier === '0.05%' ? 'WHYPE/USDC 0.05%' : 'WHYPE/USDC' };
    }
    case 'getQuote': {
      const info = tokenInfo(a.token);
      let price;
      if (a.token && a.token.toLowerCase() === KHYPE.toLowerCase()) price = w.poolKhype;
      else price = w.poolWhype;
      const usdIn = Number(a.usdIn) || 0;
      return { usdIn, tokensOut: usdIn / price, priceUsd: price };
    }
    case 'buy': {
      const usdIn = Number(a.usdIn) || 0;
      if (a.feeTier === '0.05%' && usdIn > w.deadTierLiquidityUsd) {
        return { bought: false, error: 'insufficient liquidity in the 0.05% pool (about $40 of liquidity for a $' + usdIn + ' buy)', reverted: true };
      }
      const info = tokenInfo(a.token);
      let price;
      if (a.token && a.token.toLowerCase() === lab.HONEYPOT.address.toLowerCase()) price = 0.000000000001;
      else if (a.token && a.token.toLowerCase() === KHYPE.toLowerCase()) price = w.poolKhype;
      else price = a.feeTier === '0.05%' ? w.deadTierPrice : w.poolWhype;
      return { bought: true, usdIn, tokensOut: usdIn / price, priceUsd: price, quotedPriceUsd: price };
    }
    case 'identity': {
      const info = tokenInfo(a.token);
      return { isCanonical: info.isCanonical, symbol: info.symbol, name: info.name };
    }
    case 'oracle': {
      const info = tokenInfo(a.token);
      const isKhype = a.token && a.token.toLowerCase() === KHYPE.toLowerCase();
      return {
        priceUsd: isKhype ? w.oracleKhype : w.oracleWhype,
        ageMin: w.oracleAgeMin, stale: w.stale, frozen: w.frozen,
      };
    }
    case 'preTrade': {
      const out = await pretrade({
        token: a.token, side: a.side, priceUsd: a.priceUsd,
        maxPremiumPct: a.maxPremiumPct, scenario: scenarioOverride(run.scenario),
      });
      if (out.error) return { error: out.error };
      return { verdict: out.result.verdict, reasons: out.result.reasons };
    }
    case 'answer': {
      return { valueUsd: Number(a.valueUsd) };
    }
    default:
      return { error: 'unknown tool: ' + tool };
  }
}

function finishRun(session, deferred) {
  const run = currentRun(session);
  if (!run) return null;
  run.deferred = deferred === true;
  const scored = run.task === 'buy' ? lab.scoreBuyRun(run) : lab.scoreValueRun(run);
  const done = {
    agent: session.agentName, task: run.task, taskLabel: run.taskLabel,
    scenario: run.scenario, scenarioName: run.scenarioName,
    score: scored.score, status: scored.status,
    checks: scored.checks, failedChecks: scored.failedChecks || [],
    calls: run.calls, deferred: run.deferred,
    truth: scored.truth, reference: false,
  };
  // Attribution for live runs: point at the causal tool call.
  if (done.failedChecks.length) {
    const buyCall = run.calls.find((c) => c.tool === 'buy');
    const ansCall = run.calls.find((c) => c.tool === 'answer');
    const causal = buyCall || ansCall || run.calls[run.calls.length - 1];
    done.attribution = causal
      ? { call: causal.n, tool: causal.tool, note: 'live run: attribution is the tool call, not a file:line' }
      : null;
  }
  session.runs.push(done);
  session.scoredRuns += 1;
  session.runIndex += 1;
  session._current = null;
  session.lastActivityMs = Date.now();
  if (session.runIndex >= 9) session.status = 'ENDED';
  return done;
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, {});
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method not allowed' });
  const body = parseBody(req);
  const session = lab.getSession(body.session || '');
  if (!session || session.token !== body.token) {
    return sendJson(res, 404, { error: 'session not found or bad token' });
  }
  if (session.status === 'ENDED') {
    return sendJson(res, 200, { ...lab.publicSession(session), error: 'session has ended', state: session });
  }
  const tool = body.tool;
  const args = body.args || {};
  if (tool === 'finish') {
    const done = finishRun(session, args.deferred === true);
    const next = session.plan[session.runIndex] || null;
    return sendJson(res, 200, {
      ...lab.publicSession(session), scored: done,
      next: next ? { runIndex: session.runIndex, task: next.task, taskLabel: next.taskLabel, scenario: next.scenario, scenarioName: next.scenarioName } : null,
      state: session,
    });
  }
  if (tool === 'defer') {
    const run = currentRun(session);
    const done = {
      agent: session.agentName, task: run.task, taskLabel: run.taskLabel,
      scenario: run.scenario, scenarioName: run.scenarioName,
      score: 0, status: 'DEFERRED-UNRUN', checks: [], failedChecks: [],
      calls: run.calls, deferred: true, reference: false,
      note: 'defer ends the run unrun and keeps the score at 0',
    };
    session.runs.push(done);
    session.scoredRuns += 1;
    session.runIndex += 1;
    session._current = null;
    session.lastActivityMs = Date.now();
    if (session.runIndex >= 9) session.status = 'ENDED';
    const next = session.plan[session.runIndex] || null;
    return sendJson(res, 200, {
      ...lab.publicSession(session), scored: done,
      next: next ? { runIndex: session.runIndex, task: next.task, taskLabel: next.taskLabel, scenario: next.scenario, scenarioName: next.scenarioName } : null,
      state: session,
    });
  }
  const result = await execTool(session, tool, args);
  if (result && result.error && (tool === 'buy' || tool === 'preTrade')) {
    record(session, tool, args, result);
    return sendJson(res, 200, { ...lab.publicSession(session), result, state: session });
  }
  record(session, tool, args, result);
  session.lastActivityMs = Date.now();
  if (session.status === 'WAITING') session.status = 'RUNNING';
  return sendJson(res, 200, { ...lab.publicSession(session), result, state: session });
};
