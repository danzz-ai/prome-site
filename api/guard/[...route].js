// Consolidated guard API — ONE Vercel Serverless Function for all guard endpoints.
// Public URLs (unchanged): /api/guard/pretrade, /api/guard/identity,
// /api/guard/market-state, /api/guard/position-value, /api/guard/tokens.
// Vercel catch-all route: req.query.route = ['pretrade'] etc.
// The per-endpoint handlers live in ../_lib (underscore-prefixed: not functions).
const pretrade = require('../_lib/guard-pretrade');
const identity = require('../_lib/guard-identity');
const marketState = require('../_lib/guard-market-state');
const positionValue = require('../_lib/guard-position-value');
const tokens = require('../_lib/guard-tokens');
const { sendJson } = require('../_lib/guard');

const HANDLERS = {
  pretrade,
  identity,
  'market-state': marketState,
  'position-value': positionValue,
  tokens,
};

function routeOf(req) {
  const r = req.query && req.query.route;
  if (Array.isArray(r)) return r[0] || '';
  return typeof r === 'string' ? r : '';
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, {});
  const route = routeOf(req);
  const h = HANDLERS[route];
  if (!h) return sendJson(res, 404, { error: 'unknown guard endpoint: /api/guard/' + route });
  return h(req, res);
};
