const express = require('express');
const { config } = require('../config');
const { parseWebhookPayload } = require('../utils/validators');
const { markAsRead } = require('../services/whatsapp');
const { handleMessage } = require('../handlers/messageHandler');
const logger = require('../utils/logger');

const router = express.Router();

// ─── VERIFICACIÓN DEL WEBHOOK (GET) ─────────────────────────────────────────

router.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === config.whatsapp.verifyToken) {
    logger.info('Webhook verificado por Meta');
    return res.status(200).send(challenge);
  }

  logger.warn('Intento de verificación fallido', { mode, token });
  return res.sendStatus(403);
});

// ─── RECIBIR MENSAJES (POST) ─────────────────────────────────────────────────

router.post('/webhook', async (req, res) => {
  // Responder 200 de inmediato para que Meta no reintente
  res.sendStatus(200);

  const body = req.body;
  if (body?.object !== 'whatsapp_business_account') return;

  const parsed = parseWebhookPayload(body);
  if (!parsed) {
    logger.debug('Payload sin mensaje válido, ignorando');
    return;
  }

  // Marcar como leído de forma asíncrona
  markAsRead(parsed.messageId).catch(() => {});

  // Procesar mensaje de forma asíncrona (no bloquea la respuesta 200)
  handleMessage(parsed).catch((err) => {
    logger.error('Error no capturado en handleMessage', {
      phone: parsed.phone,
      error: err.message,
    });
  });
});

// ─── HEALTH CHECK ────────────────────────────────────────────────────────────

router.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Valentina v3 - GRUPO GH',
    timestamp: new Date().toISOString(),
  });
});

module.exports = router;
