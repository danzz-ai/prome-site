// Prome guard SDK — posts to the same-origin guard API, so it works on any
// host (the Vercel deployment, or promeagent.com once the domain is attached).
// No API key. Read-only: the guard never moves funds and never asks for a signature.

const BASE = '';

async function call(path, opts) {
  const r = await fetch(BASE + path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts && opts.headers ? opts.headers : {}) },
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || ('guard API http ' + r.status));
  return j;
}

export async function preTrade({ token, side = 'buy', priceUsd, maxPremiumPct = 3 }) {
  return call('/api/guard/pretrade', {
    method: 'POST',
    body: JSON.stringify({ token, side, priceUsd, maxPremiumPct }),
  });
}

export async function checkIdentity(token) {
  return call('/api/guard/identity?token=' + encodeURIComponent(token));
}

export async function marketState(token) {
  return call('/api/guard/market-state?token=' + encodeURIComponent(token));
}

export async function positionValue(token, balance) {
  return call('/api/guard/position-value?token=' + encodeURIComponent(token) + '&balance=' + encodeURIComponent(balance));
}

export async function listTokens() {
  return call('/api/guard/tokens');
}
