// Consolidated lab sessions API — ONE Vercel Serverless Function for all test endpoints.
// Public URLs (unchanged): /api/test/session, /api/test/next, /api/test/tools,
// /api/test/report, /api/test/board, /api/test/demo.
// Routing is done by EXPLICIT vercel.json rewrites (not a catch-all):
//   /api/test/session -> /api/test?endpoint=session (etc.)
// The catch-all [...route].js did NOT populate req.query.route on live Vercel,
// so this dispatcher reads req.query.endpoint (fallback: req.query.route).
// The per-endpoint handlers live in ./_lib (underscore-prefixed: not functions).
const session = require('./_lib/test-session');
const next = require('./_lib/test-next');
const tools = require('./_lib/test-tools');
const report = require('./_lib/test-report');
const board = require('./_lib/test-board');
const demo = require('./_lib/test-demo');
const { sendJson } = require('./_lib/guard');

const HANDLERS = { session, next, tools, report, board, demo };

function endpointOf(req) {
  const q = req.query || {};
  const e = q.endpoint;
  if (typeof e === 'string' && e) return e;
  if (Array.isArray(e)) return e[0] || '';
  // Fallback for the old catch-all behaviour (e.g. ?route=board).
  const r = q.route;
  if (Array.isArray(r)) return r[0] || '';
  return typeof r === 'string' ? r : '';
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, {});
  const endpoint = endpointOf(req);
  const h = HANDLERS[endpoint];
  if (!h) return sendJson(res, 404, { error: 'unknown test endpoint: /api/test/' + endpoint });
  return h(req, res);
};
