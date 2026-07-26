// index.js — Cloudflare Solver API
// Koi bhi URL do → CF/Turnstile solve karke cookies + HTML return karta hai
// Tumhara backend is API ko call kare, cookies lekar apne requests mein use kare

const express = require('express');
const axios   = require('axios');
const cors    = require('cors');
const rateLimit = require('express-rate-limit');

const app  = express();
const PORT = process.env.PORT || 3000;

// FlareSolverr is same container mein chalega (Render pe dono ek saath)
const FLARE = process.env.FLARESOLVERR_URL || 'http://localhost:8191';

app.use(cors());
app.use(express.json());
app.use(rateLimit({ windowMs: 60000, max: 60 }));

// ─── FlareSolverr ko call karo ────────────────────────────────────────────────
async function callFlare(payload) {
  const res = await axios.post(`${FLARE}/v1`, payload, {
    timeout: 90000,
    headers: { 'Content-Type': 'application/json' },
  });
  return res.data;
}

// ═══════════════════════════════════════════════════════════════════════════════

// ─── GET / ── Docs ─────────────────────────────────────────────────────────────
app.get('/', (_, res) => res.json({
  name: '🔓 Cloudflare Solver API',
  description: 'URL do → CF/Turnstile solve → cookies + HTML wapas lo',
  endpoints: {
    'POST /solve': {
      body: { url: 'https://target-site.com/page' },
      returns: 'cookies[], userAgent, html, status',
    },
    'POST /solve-post': {
      body: { url: 'https://target-site.com/', postData: 'key=value' },
      returns: 'cookies[], userAgent, html',
    },
    'GET /health': 'API + FlareSolverr status',
  },
  usage: `
  // Tumhara backend aise use kare:
  const r = await fetch('https://THIS-API.onrender.com/solve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: 'https://hdhub4u.cl/' })
  });
  const { cookies, userAgent, html } = await r.json();
  // Ab in cookies se apne axios requests karo
  `,
}));

// ─── POST /solve ── GET request solve karo ────────────────────────────────────
app.post('/solve', async (req, res) => {
  const { url, timeout = 60000 } = req.body;

  if (!url) {
    return res.status(400).json({ error: '"url" field required', example: { url: 'https://example.com/' } });
  }

  try {
    const data = await callFlare({
      cmd: 'request.get',
      url,
      maxTimeout: timeout,
    });

    if (data.status !== 'ok') {
      return res.status(502).json({
        error: 'FlareSolverr failed',
        message: data.message,
        tip: 'Site ne captcha escalate kar diya ho sakta hai — retry karo',
      });
    }

    const sol = data.solution;

    return res.json({
      success: true,
      url: sol.url,
      status: sol.status,

      // ← Yeh cookies tumhare backend ko chahiye
      cookies: sol.cookies,

      // ← Yeh userAgent bhi same use karo apne requests mein
      userAgent: sol.userAgent,

      // ← Full rendered HTML (agar tumhe scraping bhi karni ho)
      html: sol.response,

      // Helper: cookies ko header string mein bhi deta hai
      // e.g. "cf_clearance=abc123; __cfduid=xyz"
      cookieHeader: sol.cookies
        .map(c => `${c.name}=${c.value}`)
        .join('; '),

      // Sirf CF-related cookies alag se
      cfCookies: sol.cookies.filter(c =>
        ['cf_clearance', '__cf_bm', '__cfduid', 'cf_chl_2', 'cf_chl_prog'].includes(c.name)
      ),
    });

  } catch (err) {
    if (err.code === 'ECONNREFUSED') {
      return res.status(503).json({
        error: 'FlareSolverr not running',
        fix: 'FLARESOLVERR_URL env set karo ya FlareSolverr service deploy karo',
      });
    }
    return res.status(500).json({ error: err.message });
  }
});

// ─── POST /solve-post ── POST request solve karo ─────────────────────────────
app.post('/solve-post', async (req, res) => {
  const { url, postData = '', timeout = 60000 } = req.body;

  if (!url) return res.status(400).json({ error: '"url" field required' });

  try {
    const data = await callFlare({
      cmd: 'request.post',
      url,
      postData,
      maxTimeout: timeout,
    });

    if (data.status !== 'ok') {
      return res.status(502).json({ error: data.message });
    }

    const sol = data.solution;
    return res.json({
      success: true,
      cookies: sol.cookies,
      userAgent: sol.userAgent,
      html: sol.response,
      cookieHeader: sol.cookies.map(c => `${c.name}=${c.value}`).join('; '),
      cfCookies: sol.cookies.filter(c =>
        ['cf_clearance', '__cf_bm', '__cfduid'].includes(c.name)
      ),
    });

  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ─── GET /health ──────────────────────────────────────────────────────────────
app.get('/health', async (_, res) => {
  let flareStatus = 'unknown';
  let flareVersion = null;

  try {
    const r = await axios.get(`${FLARE}/health`, { timeout: 5000 });
    flareStatus = 'ok';
    flareVersion = r.data?.version;
  } catch (e) {
    flareStatus = `unreachable: ${e.message}`;
  }

  res.json({
    api: 'ok',
    uptime: Math.round(process.uptime()),
    flaresolverr: {
      url: FLARE,
      status: flareStatus,
      version: flareVersion,
    },
  });
});

app.use((_, res) => res.status(404).json({ error: 'Not found. GET / dekho.' }));

app.listen(PORT, '0.0.0.0', () => {
  console.log(`🔓 CF Solver API running on port ${PORT}`);
  console.log(`🔥 FlareSolverr: ${FLARE}`);
});
