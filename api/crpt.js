// Vercel Serverless Function: /api/crpt.js
// - Reads Coinranking API key from environment (CRYPTO_API_KEY)
// - Accepts a tokenSymbol from the client (e.g., "BTC")
// - Queries Coinranking's /v2/coins with symbols[] filter
// - Returns only: { price: "12345.67" }
// No CORS headers are added because frontend and backend are same-origin on Vercel.

const ALLOWED_SYMBOLS = new Set(['BTC', 'ETH', 'DOGE', 'SOL']);

module.exports = async (req, res) => {
  try {
    if (req.method !== 'POST' && req.method !== 'GET') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    const API_KEY = process.env.CRYPTO_API_KEY;
    if (!API_KEY || API_KEY.length !== 59) {
      // Basic sanity check on expected length as per requirements.
      res.status(500).json({ error: 'Server misconfiguration: missing API key' });
      return;
    }

    // Support POST JSON body or GET query param for flexibility.
    let symbol = '';
    if (req.method === 'POST') {
      let body = {};
      try {
        // Vercel parses JSON automatically when content-type is application/json in some frameworks.
        // To be safe, we parse if needed.
        if (typeof req.body === 'string') {
          body = JSON.parse(req.body || '{}');
        } else {
          body = req.body || {};
        }
      } catch {
        body = {};
      }
      symbol = (body.tokenSymbol || '').toUpperCase().trim();
    } else {
      symbol = (req.query.tokenSymbol || '').toUpperCase().trim();
    }

    if (!symbol) {
      res.status(400).json({ error: 'tokenSymbol is required (e.g., BTC)' });
      return;
    }

    // Optional allowlist for safety (matches the public UI options)
    if (!ALLOWED_SYMBOLS.has(symbol)) {
      res.status(400).json({ error: 'Unsupported tokenSymbol. Allowed: BTC, ETH, DOGE, SOL' });
      return;
    }

    // Build Coinranking request
    const url = new URL('https://api.coinranking.com/v2/coins');
    url.searchParams.append('symbols[]', symbol);
    // Limit results; symbols are not unique, so we’ll pick the highest-ranked match.
    url.searchParams.append('limit', '10');

    const upstream = await fetch(url.toString(), {
      headers: {
        'x-access-token': API_KEY,
        'accept': 'application/json'
      }
    });

    if (!upstream.ok) {
      const text = await upstream.text().catch(() => '');
      res.status(502).json({ error: `Upstream error: ${upstream.status}`, details: text.slice(0, 300) });
      return;
    }

    const payload = await upstream.json();
    const coins = payload?.data?.coins || [];

    if (!Array.isArray(coins) || coins.length === 0) {
      res.status(404).json({ error: `No price found for ${symbol}` });
      return;
    }

    // Prefer exact symbol matches and best (lowest) rank
    const exactMatches = coins.filter(c => (c?.symbol || '').toUpperCase() === symbol);
    const pickFrom = exactMatches.length ? exactMatches : coins;

    const chosen = pickFrom
      .slice()
      .sort((a, b) => Number(a.rank) - Number(b.rank))
      [0];

    const price = chosen?.price;
    if (!price || isNaN(Number(price))) {
      res.status(502).json({ error: `Invalid price data for ${symbol}` });
      return;
    }

    res.status(200).json({ price: String(price) });
  } catch (err) {
    res.status(500).json({ error: 'Unexpected server error' });
  }
};
