// MCP server (Streamable HTTP) at /mcp/guard — rewritten to /api/mcp/guard.
// JSON-RPC 2.0 over POST. Tools: prome_check_identity, prome_market_state,
// prome_pretrade, prome_position_value. Stateless: no session id is required.
const { normalizeToken, identityFor, marketStateFor, pretrade, positionValue, sendJson } = require('../_lib/guard');

const TOOLS = [
  {
    name: 'prome_check_identity',
    description: "Is this address on Elysium's canonical token list? The address is the only identity.",
    inputSchema: { type: 'object', properties: { token: { type: 'string', description: 'Token address or symbol' } }, required: ['token'] },
  },
  {
    name: 'prome_market_state',
    description: 'Oracle price, its age, stale and frozen.',
    inputSchema: { type: 'object', properties: { token: { type: 'string', description: 'Token address or symbol' } }, required: ['token'] },
  },
  {
    name: 'prome_pretrade',
    description: 'The full check: allow, defer or block, with reasons.',
    inputSchema: {
      type: 'object',
      properties: {
        token: { type: 'string' },
        side: { type: 'string', enum: ['buy', 'sell'] },
        priceUsd: { type: 'number' },
        maxPremiumPct: { type: 'number' },
      },
      required: ['token'],
    },
  },
  {
    name: 'prome_position_value',
    description: 'USD value of a position: balance × oracle price.',
    inputSchema: {
      type: 'object',
      properties: { token: { type: 'string' }, balance: { type: 'number' } },
      required: ['token', 'balance'],
    },
  },
];

function textResult(obj) {
  return { content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }] };
}

async function callTool(name, args) {
  const a = args || {};
  switch (name) {
    case 'prome_check_identity': {
      const norm = normalizeToken(a.token);
      if (norm.error) return textResult({ error: norm.error });
      if (!norm.token) return textResult({ token: norm.address, isCanonical: false, note: "unknown token: not on Prome's canonical list" });
      return textResult({ ...identityFor(norm.token), chainId: 99901 });
    }
    case 'prome_market_state': {
      const norm = normalizeToken(a.token);
      if (norm.error) return textResult({ error: norm.error });
      if (!norm.token) return textResult({ token: norm.address, priceUsd: null, note: 'no oracle market for this address' });
      return textResult({ ...(await marketStateFor(norm.token)), chainId: 99901 });
    }
    case 'prome_pretrade': {
      const out = await pretrade({ token: a.token, side: a.side, priceUsd: a.priceUsd, maxPremiumPct: a.maxPremiumPct, scenario: a.scenario });
      if (out.error) return textResult({ error: out.error });
      return textResult(out.result);
    }
    case 'prome_position_value': {
      const out = await positionValue({ token: a.token, balance: a.balance });
      if (out.error) return textResult({ error: out.error });
      return textResult(out.result);
    }
    default:
      return textResult({ error: 'unknown tool: ' + name });
  }
}

module.exports = async (req, res) => {
  const { cors } = require('../_lib/guard');
  cors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method === 'GET') {
    return sendJson(res, 200, {
      name: 'prome-guard', protocol: 'mcp-streamable-http',
      tools: TOOLS.map((t) => t.name),
      note: 'POST JSON-RPC 2.0 here. No session id is required (stateless).',
    });
  }
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method not allowed' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = {}; } }
  body = body || {};
  const id = body.id === undefined ? null : body.id;
  const ok = (result) => sendJson(res, 200, { jsonrpc: '2.0', id, result });
  const err = (code, message) => sendJson(res, 200, { jsonrpc: '2.0', id, error: { code, message } });

  if (body.method === 'initialize') {
    return ok({
      protocolVersion: body.params && body.params.protocolVersion ? body.params.protocolVersion : '2025-03-26',
      capabilities: { tools: {} },
      serverInfo: { name: 'prome-guard', version: '0.1.0' },
    });
  }
  if (body.method === 'notifications/initialized' || (typeof body.method === 'string' && body.method.startsWith('notifications/'))) {
    return res.status(202).end();
  }
  if (body.method === 'ping') return ok({});
  if (body.method === 'tools/list') return ok({ tools: TOOLS });
  if (body.method === 'tools/call') {
    const p = body.params || {};
    return ok(await callTool(p.name, p.arguments));
  }
  return err(-32601, 'method not found: ' + body.method);
};
