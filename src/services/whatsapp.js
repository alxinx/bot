const axios = require('axios');
const { config } = require('../config');
const logger = require('../utils/logger');

const api = axios.create({
  baseURL: config.whatsapp.apiUrl,
  timeout: config.timeouts.whatsapp,
  headers: {
    Authorization: `Bearer ${config.whatsapp.accessToken}`,
    'Content-Type': 'application/json',
  },
});

/**
 * Envía un mensaje de texto
 */
async function sendText(phone, text) {
  try {
    const { data } = await api.post('/messages', {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: phone,
      type: 'text',
      text: { body: text, preview_url: false },
    });
    logger.debug('Texto enviado', { phone, messageId: data.messages?.[0]?.id });
    return data;
  } catch (err) {
    logger.error('Error enviando texto', { phone, error: err.message });
    throw err;
  }
}

/**
 * Envía una imagen por URL
 */
async function sendImage(phone, imageUrl, caption = '') {
  try {
    const { data } = await api.post('/messages', {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: phone,
      type: 'image',
      image: { link: imageUrl, caption },
    });
    logger.debug('Imagen enviada', { phone, imageUrl });
    return data;
  } catch (err) {
    logger.error('Error enviando imagen', { phone, error: err.message });
    throw err;
  }
}

/**
 * Envía texto + múltiples imágenes (texto primero, luego imágenes)
 */
async function sendTextWithImages(phone, text, imageUrls = []) {
  await sendText(phone, text);

  for (const url of imageUrls.slice(0, 3)) {
    await sendImage(phone, url);
    // Pequeño delay para evitar throttling
    await new Promise((r) => setTimeout(r, 300));
  }
}

/**
 * Marca un mensaje como leído
 */
async function markAsRead(messageId) {
  try {
    await api.post('/messages', {
      messaging_product: 'whatsapp',
      status: 'read',
      message_id: messageId,
    });
  } catch (err) {
    logger.warn('Error marcando mensaje como leído', { messageId, error: err.message });
  }
}

/**
 * Descarga un media de WhatsApp y retorna el buffer
 */
async function downloadMedia(mediaId) {
  try {
    // 1. Obtener URL del media
    const { data: mediaInfo } = await axios.get(
      `https://graph.facebook.com/v20.0/${mediaId}`,
      {
        headers: { Authorization: `Bearer ${config.whatsapp.accessToken}` },
        timeout: config.timeouts.whatsapp,
      }
    );

    // 2. Descargar el archivo
    const response = await axios.get(mediaInfo.url, {
      headers: { Authorization: `Bearer ${config.whatsapp.accessToken}` },
      responseType: 'arraybuffer',
      timeout: 60000,
    });

    return {
      buffer: Buffer.from(response.data),
      mimeType: mediaInfo.mime_type,
      url: mediaInfo.url,
    };
  } catch (err) {
    logger.error('Error descargando media', { mediaId, error: err.message });
    throw err;
  }
}

module.exports = { sendText, sendImage, sendTextWithImages, markAsRead, downloadMedia };
