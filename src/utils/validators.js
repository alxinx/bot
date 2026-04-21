const SUPPORTED_TYPES = ['text', 'audio', 'image'];

/**
 * Extrae los datos relevantes del payload de WhatsApp
 */
function parseWebhookPayload(body) {
  try {
    const entry = body?.entry?.[0];
    const change = entry?.changes?.[0];
    const value = change?.value;
    const message = value?.messages?.[0];
    const contact = value?.contacts?.[0];

    if (!message) return null;

    return {
      messageId: message.id,
      phone: message.from,
      name: contact?.profile?.name || 'Cliente',
      timestamp: message.timestamp,
      type: message.type,
      text: message.text?.body || null,
      audio: message.audio || null,
      image: message.image || null,
      document: message.document || null,
      raw: message,
    };
  } catch {
    return null;
  }
}

/**
 * Valida que el tipo de mensaje sea soportado
 */
function isSupportedType(type) {
  return SUPPORTED_TYPES.includes(type);
}

/**
 * Normaliza número de teléfono (remueve + y espacios)
 */
function normalizePhone(phone) {
  return phone.replace(/[^0-9]/g, '');
}

module.exports = { parseWebhookPayload, isSupportedType, normalizePhone };
