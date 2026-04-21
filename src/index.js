const express = require('express');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const { config, validate } = require('./config');
const webhookRouter = require('./routes/webhook');
const dashboardRouter = require('./routes/dashboard');
const logger = require('./utils/logger');

// ─── VALIDAR CONFIG ───────────────────────────────────────────────────────────
try {
  validate();
} catch (err) {
  // Advertencia pero no crash — el panel de control mostrará qué falta
  logger.warn('Configuración incompleta, algunas funciones pueden fallar', { error: err.message });
}

const app = express();

// ─── MIDDLEWARES GLOBALES ─────────────────────────────────────────────────────

// Parsear JSON (raw body para verificar firma si se necesita)
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));

// Logging HTTP
app.use(
  morgan('combined', {
    stream: { write: (msg) => logger.http(msg.trim()) },
    skip: (req) => req.path === '/health',
  })
);

// Rate limiting — Meta puede enviar múltiples webhooks en ráfaga
const limiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minuto
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests' },
  skip: (req) => req.path === '/health',
});
app.use(limiter);

// ─── RUTAS ────────────────────────────────────────────────────────────────────
app.use('/admin', dashboardRouter);
app.use('/', webhookRouter);

// 404
app.use((req, res) => res.status(404).json({ error: 'Not found' }));

// Error handler global
app.use((err, req, res, next) => {
  logger.error('Error no manejado en Express', { error: err.message, stack: err.stack });
  res.status(500).json({ error: 'Internal server error' });
});

// ─── INICIAR ──────────────────────────────────────────────────────────────────
const server = app.listen(config.app.port, () => {
  logger.info(`Valentina v3 iniciada`, {
    port: config.app.port,
    env: config.app.env,
    phoneId: config.whatsapp.phoneId,
  });
});

// Graceful shutdown
process.on('SIGTERM', () => {
  logger.info('SIGTERM recibido, cerrando servidor...');
  server.close(() => {
    logger.info('Servidor cerrado correctamente');
    process.exit(0);
  });
});

process.on('uncaughtException', (err) => {
  logger.error('Excepción no capturada', { error: err.message, stack: err.stack });
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  logger.error('Promise rechazada sin manejar', { reason: String(reason) });
});

module.exports = app;
