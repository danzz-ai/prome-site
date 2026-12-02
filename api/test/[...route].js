// Consolidated lab sessions API — ONE Vercel Serverless Function for all test endpoints.
// Public URLs (unchanged): /api/test/session, /api/test/next, /api/test/tools,
// /api/test/report, /api/test/board, /api/test/demo.
// Vercel catch-all route: req.query.route = ['session'] etc.
// The per-endpoint handlers live in ../_lib (underscore-prefixed: not functions).
const session = require('../_lib/test-session');
const next = require('../_lib/test-next');
const tools = require('../_lib/test-tools');
const report = require('../_lib/test-report');
const board = require('../_lib/test-board');
const demo = require('../_lib/test-demo');
const { sendJson } = require('../_lib/guard');

const HANDLERS = { session, next, tools, report, board, demo };

function routeOf(req) {
  const r = req.query && req.query.route;
  if (Array.isArray(r)) return r[0] || '';
  return typeof r === 'string' ? r : '';
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, {});
  const route = routeOf(req);
  const h = HANDLERS[route];
  if (!h) return sendJson(res, 404, { error: 'unknown test endpoint: /api/test/' + route });
  return h(req, res);
};
