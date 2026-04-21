const express = require('express');
const fs = require('fs');
const path = require('path');
const os = require('os');

const router = express.Router();
const startTime = Date.now();
const DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD;

// ─── AUTH ─────────────────────────────────────────────────────────────────────

function auth(req, res, next) {
  if (!DASHBOARD_PASSWORD) return next();
  if (req.path === '/login' || req.path === '/login/') return next();
  const cookie = req.headers.cookie || '';
  const match = cookie.match(/dash_auth=([^;]+)/);
  if (match && match[1] === DASHBOARD_PASSWORD) return next();
  res.redirect('/admin/login');
}

router.get('/login', (req, res) => {
  if (!DASHBOARD_PASSWORD) return res.redirect('/admin');
  const err = req.query.error ? '<p class="err">Contraseña incorrecta</p>' : '';
  res.send(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<title>Login – Panel Valentina</title>
<style>*{margin:0;padding:0;box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh}
.card{background:#1e293b;border:1px solid #334155;border-radius:12px;padding:36px;width:360px}
h1{color:#f1f5f9;font-size:22px;margin-bottom:6px;text-align:center}
.sub{color:#64748b;font-size:13px;text-align:center;margin-bottom:28px}
input{width:100%;padding:10px 14px;background:#0f172a;border:1px solid #334155;border-radius:6px;color:#e2e8f0;font-size:14px;margin-bottom:16px}
input:focus{outline:none;border-color:#3b82f6}
button{width:100%;padding:11px;background:#3b82f6;border:none;border-radius:6px;color:#fff;font-size:14px;font-weight:600;cursor:pointer}
button:hover{background:#2563eb}
.err{color:#f87171;font-size:13px;margin-bottom:14px;text-align:center}</style>
</head><body><div class="card">
<h1>🤖 Valentina Bot</h1>
<p class="sub">Panel de Control</p>
${err}
<form method="POST" action="/admin/login">
  <input type="password" name="password" placeholder="Contraseña del panel" autofocus>
  <button type="submit">Ingresar</button>
</form></div></body></html>`);
});

router.post('/login', express.urlencoded({ extended: false }), (req, res) => {
  if (req.body.password === DASHBOARD_PASSWORD) {
    res.setHeader('Set-Cookie', `dash_auth=${DASHBOARD_PASSWORD}; HttpOnly; Path=/admin; SameSite=Strict`);
    return res.redirect('/admin');
  }
  res.redirect('/admin/login?error=1');
});

router.use(auth);

router.get('/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'dash_auth=; HttpOnly; Path=/admin; Max-Age=0');
  res.redirect('/admin/login');
});

// ─── DASHBOARD HTML ───────────────────────────────────────────────────────────

router.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/dashboard.html'));
});

// ─── API: STATUS ──────────────────────────────────────────────────────────────

router.get('/api/status', (req, res) => {
  const uptime = Date.now() - startTime;
  const mem = process.memoryUsage();
  res.json({
    online: true,
    uptime,
    uptimeFormatted: formatUptime(uptime),
    nodeVersion: process.version,
    platform: os.platform(),
    memory: {
      used: Math.round(mem.heapUsed / 1024 / 1024),
      total: Math.round(mem.heapTotal / 1024 / 1024),
    },
    configChecks: getConfigChecks(),
  });
});

// ─── API: LOGS ────────────────────────────────────────────────────────────────

router.get('/api/logs', (req, res) => {
  const type = req.query.type === 'error' ? 'error' : 'combined';
  const limit = Math.min(parseInt(req.query.lines || '200', 10), 500);
  const logFile = path.join(__dirname, '../../logs', `${type}.log`);

  try {
    if (!fs.existsSync(logFile)) return res.json({ entries: [] });
    const lines = fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean);
    const entries = lines.slice(-limit).reverse().map(line => {
      try { return JSON.parse(line); } catch { return { message: line, level: 'info' }; }
    });
    res.json({ entries });
  } catch (e) {
    res.json({ entries: [], error: e.message });
  }
});

// ─── API: LOG STREAM (SSE) ────────────────────────────────────────────────────

router.get('/api/logs/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const logFile = path.join(__dirname, '../../logs/combined.log');
  let lastSize = 0;
  try { if (fs.existsSync(logFile)) lastSize = fs.statSync(logFile).size; } catch {}

  const interval = setInterval(() => {
    try {
      if (!fs.existsSync(logFile)) return;
      const stat = fs.statSync(logFile);
      if (stat.size <= lastSize) return;
      const fd = fs.openSync(logFile, 'r');
      const buf = Buffer.alloc(stat.size - lastSize);
      fs.readSync(fd, buf, 0, buf.length, lastSize);
      fs.closeSync(fd);
      lastSize = stat.size;
      buf.toString('utf8').trim().split('\n').filter(Boolean).forEach(line => {
        res.write(`data: ${line}\n\n`);
      });
    } catch {}
  }, 1000);

  req.on('close', () => clearInterval(interval));
});

// ─── API: CONVERSACIONES ──────────────────────────────────────────────────────

router.get('/api/conversations', async (req, res) => {
  try {
    const { createClient } = require('@supabase/supabase-js');
    const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_API_KEY);
    const { data, error } = await supabase
      .from('conversaciones')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(100);
    if (error) throw error;
    res.json({ conversations: data || [] });
  } catch (e) {
    res.json({ conversations: [], error: e.message });
  }
});

// ─── API: STATS ───────────────────────────────────────────────────────────────

router.get('/api/stats', async (req, res) => {
  try {
    const { createClient } = require('@supabase/supabase-js');
    const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_API_KEY);
    const [pedidos, bloqueados, productos, conversaciones] = await Promise.all([
      supabase.from('pedidos').select('*', { count: 'exact', head: true }),
      supabase.from('lista_negra').select('*', { count: 'exact', head: true }),
      supabase.from('productos').select('*', { count: 'exact', head: true }),
      supabase.from('conversaciones').select('*', { count: 'exact', head: true }),
    ]);
    res.json({
      pedidos: pedidos.count ?? 0,
      bloqueados: bloqueados.count ?? 0,
      productos: productos.count ?? 0,
      conversaciones: conversaciones.count ?? 0,
    });
  } catch (e) {
    res.json({ error: e.message, pedidos: 0, bloqueados: 0, productos: 0, conversaciones: 0 });
  }
});

// ─── HELPERS ──────────────────────────────────────────────────────────────────

function getConfigChecks() {
  const PLACEHOLDERS = ['your_', 'sk-your_', 'your_verify_token', 'your_gemini', 'your_gmail', 'your_sheets', 'your_project', '<'];
  const vars = [
    { key: 'SUPABASE_URL',           label: 'Supabase URL',              required: true },
    { key: 'SUPABASE_API_KEY',       label: 'Supabase API Key',          required: true },
    { key: 'WHATSAPP_PHONE_ID',      label: 'WhatsApp Phone Number ID',  required: true },
    { key: 'WHATSAPP_ACCESS_TOKEN',  label: 'WhatsApp Access Token',     required: true },
    { key: 'VERIFY_TOKEN',           label: 'Webhook Verify Token',      required: true },
    { key: 'OPENAI_API_KEY',         label: 'OpenAI API Key',            required: true },
    { key: 'GOOGLE_GEMINI_API_KEY',  label: 'Google Gemini API Key',     required: true },
    { key: 'GMAIL_USER',             label: 'Gmail Usuario',             required: false },
    { key: 'GMAIL_CLIENT_ID',        label: 'Gmail OAuth Client ID',     required: false },
    { key: 'GMAIL_CLIENT_SECRET',    label: 'Gmail OAuth Client Secret', required: false },
    { key: 'GMAIL_REFRESH_TOKEN',    label: 'Gmail Refresh Token',       required: false },
    { key: 'DASHBOARD_PASSWORD',     label: 'Contraseña del Panel',      required: false },
  ];

  return vars.map(({ key, label, required }) => {
    const val = process.env[key];
    let status = 'ok';
    let message = '';
    if (!val) {
      status = required ? 'error' : 'warning';
      message = required ? 'Requerida — el bot no puede funcionar sin esta variable' : 'Opcional — funcionalidad no disponible';
    } else if (PLACEHOLDERS.some(p => val.includes(p))) {
      status = 'warning';
      message = 'Contiene valor placeholder — reemplaza con tu credencial real';
    }
    return { key, label, status, message, hasValue: !!val };
  });
}

function formatUptime(ms) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (d > 0) return `${d}d ${h % 24}h ${m % 60}m`;
  if (h > 0) return `${h}h ${m % 60}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

module.exports = router;
