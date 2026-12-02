// Consolidated guard API — ONE Vercel Serverless Function for all guard endpoints.
// Public URLs (unchanged): /api/guard/pretrade, /api/guard/identity,
// /api/guard/market-state, /api/guard/position-value, /api/guard/tokens.
// Routing is done by EXPLICIT vercel.json rewrites (not a catch-all):
//   /api/guard/pretrade -> /api/guard?endpoint=pretrade (etc.)
// The catch-all [...route].js did NOT populate req.query.route on live Vercel,
// so this dispatcher reads req.query.endpoint (fallback: req.query.route).
// The per-endpoint handlers live in ./_lib (underscore-prefixed: not functions).
const pretrade = require('./_lib/guard-pretrade');
const identity = require('./_lib/guard-identity');
const marketState = require('./_lib/guard-market-state');
const positionValue = require('./_lib/guard-position-value');
const tokens = require('./_lib/guard-tokens');
const { sendJson } = require('./_lib/guard');

const HANDLERS = {
  pretrade,
  identity,
  'market-state': marketState,
  'position-value': positionValue,
  tokens,
};

function endpointOf(req) {
  const q = req.query || {};
  const e = q.endpoint;
  if (typeof e === 'string' && e) return e;
  if (Array.isArray(e)) return e[0] || '';
  // Fallback for the old catch-all behaviour (e.g. ?route=tokens).
  const r = q.route;
  if (Array.isArray(r)) return r[0] || '';
  return typeof r === 'string' ? r : '';
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, {});
  const endpoint = endpointOf(req);
  const h = HANDLERS[endpoint];
  if (!h) return sendJson(res, 404, { error: 'unknown guard endpoint: /api/guard/' + endpoint });
  return h(req, res);
};
