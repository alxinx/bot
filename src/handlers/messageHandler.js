const { sendText } = require('../services/whatsapp');
const { isBlocked, blockUser, loadConversation, saveConversation,
        incrementInfraction, getInfractionCount,
        incrementGrosery, getGroseryCount } = require('../services/supabase');
const { classify } = require('../services/openai');
const { notifyBlockedUser } = require('../services/email');
const { addMessage, getHistory, getContextSummary } = require('../utils/memory');
const { processAudio, processImage } = require('./processing');
const { handleCatalog } = require('./catalog');
const { handleOrders } = require('./orders');
const logger = require('../utils/logger');

// ─── RESPUESTAS FIJAS ────────────────────────────────────────────────────────

const RESPONSES = {
  blocked: '⛔ Lo sentimos, tu número ha sido bloqueado por incumplir las normas de uso de este servicio.',
  unsupportedType: '❌ Solo acepto mensajes de texto, audio e imagen. Por favor envía uno de esos tipos.',
  notClothing: '❌ La imagen que enviaste no parece ser de ropa o accesorios. Por favor envía una imagen de un producto que te interese.',
  greeting: '¡Hola! 👋 Bienvenido/a a *GRUPO GH* 👗✨\n¿En qué te puedo ayudar hoy? Puedes preguntarme por nuestro catálogo o hacer un pedido.',
  offTopic: '🤔 No entendí muy bien tu mensaje. ¿Quieres ver nuestro *catálogo* de ropa o tienes algún *pedido*? Con gusto te ayudo 😊',
  infractionWarning: (remaining) =>
    `⚠️ Tu mensaje infringe nuestras políticas de uso. Por favor mantén el respeto.\nAviso ${3 - remaining + 1} de 3. Al tercer aviso serás bloqueado/a.`,
  groseryWarning: '⚠️ El lenguaje ofensivo no está permitido en este servicio. Por favor mantén el respeto. Si continúas, serás bloqueado/a inmediatamente.',
  blockedNow: '🚫 Has sido bloqueado/a por uso de lenguaje inapropiado. Para reclamaciones contacta directamente a la tienda.',
  error: '😔 Tuve un problema procesando tu mensaje. Por favor intenta de nuevo en un momento.',
};

// ─── HANDLER PRINCIPAL ───────────────────────────────────────────────────────

async function handleMessage(parsed) {
  const { phone, name, type, text, audio, image, messageId } = parsed;

  logger.info('Procesando mensaje', { phone, type, name });

  try {
    // ── 1. VALIDAR TIPO ─────────────────────────────────────────────────────
    if (!['text', 'audio', 'image'].includes(type)) {
      await sendText(phone, RESPONSES.unsupportedType);
      return;
    }

    // ── 2. VERIFICAR BLOQUEO ────────────────────────────────────────────────
    const blocked = await isBlocked(phone);
    if (blocked) {
      await sendText(phone, RESPONSES.blocked);
      logger.info('Mensaje de usuario bloqueado rechazado', { phone });
      return;
    }

    // ── 3. PROCESAR CONTENIDO ────────────────────────────────────────────────
    let messageText = '';

    if (type === 'text') {
      messageText = text || '';
    } else if (type === 'audio') {
      try {
        messageText = await processAudio(phone, audio);
      } catch {
        await sendText(phone, '❌ No pude procesar tu nota de voz. Por favor escribe tu mensaje.');
        return;
      }
    } else if (type === 'image') {
      try {
        const { isClothing } = await processImage(phone, image);
        if (!isClothing) {
          await sendText(phone, RESPONSES.notClothing);
          return;
        }
        // Si es ropa, tratar como consulta de catálogo
        messageText = image.caption || '¿Tienen algo similar a esto?';
      } catch {
        await sendText(phone, '❌ No pude procesar la imagen. Por favor intenta con otra.');
        return;
      }
    }

    if (!messageText.trim()) {
      await sendText(phone, RESPONSES.offTopic);
      return;
    }

    // ── 4. CARGAR CONTEXTO (para enriquecer clasificación) ──────────────────
    const contextSummary = getContextSummary(phone);

    // Intentar cargar desde Supabase si la sesión está vacía
    if (!contextSummary) {
      const savedConvo = await loadConversation(phone);
      if (savedConvo?.mensajes) {
        const saved = Array.isArray(savedConvo.mensajes) ? savedConvo.mensajes : [];
        saved.slice(-6).forEach((m) => addMessage(phone, m.role, m.content));
      }
    }

    // ── 5. CLASIFICAR ────────────────────────────────────────────────────────
    const category = await classify(messageText, getContextSummary(phone));
    logger.info('Mensaje clasificado', { phone, category });

    // ── 6. RUTEO SWITCH ──────────────────────────────────────────────────────
    switch (category) {
      case 'catalogo':
        await handleCatalog(phone, messageText);
        break;

      case 'pedidos':
        await handleOrders(phone, messageText, name);
        break;

      case 'saludo':
        addMessage(phone, 'user', messageText);
        addMessage(phone, 'assistant', RESPONSES.greeting);
        await sendText(phone, RESPONSES.greeting);
        break;

      case 'offtopic':
        addMessage(phone, 'user', messageText);
        addMessage(phone, 'assistant', RESPONSES.offTopic);
        await sendText(phone, RESPONSES.offTopic);
        break;

      case 'infraccion':
        await handleInfraction(phone);
        break;

      case 'groseria':
        await handleGrosery(phone);
        break;

      default:
        await sendText(phone, RESPONSES.offTopic);
    }

    // ── 7. PERSISTIR CONTEXTO EN SUPABASE ────────────────────────────────────
    const history = getHistory(phone);
    if (history.length > 0) {
      await saveConversation(phone, history).catch((e) =>
        logger.warn('Error guardando conversación', { phone, error: e.message })
      );
    }
  } catch (err) {
    logger.error('Error en handleMessage', { phone, error: err.message, stack: err.stack });
    try {
      await sendText(phone, RESPONSES.error);
    } catch { /* silenciar error secundario */ }
  }
}

// ─── INFRACCIÓN ──────────────────────────────────────────────────────────────

async function handleInfraction(phone) {
  const newCount = await incrementInfraction(phone);
  logger.warn('Infracción registrada', { phone, count: newCount });

  if (newCount >= 3) {
    await blockUser(phone, 'infracciones_repetidas');
    await sendText(phone, RESPONSES.blockedNow);
    await notifyBlockedUser(phone, 'infracciones_repetidas', newCount);
  } else {
    await sendText(phone, RESPONSES.infractionWarning(newCount));
  }
}

// ─── GROSERÍA ────────────────────────────────────────────────────────────────

async function handleGrosery(phone) {
  const newCount = await incrementGrosery(phone);
  logger.warn('Grosería registrada', { phone, count: newCount });

  if (newCount >= 2) {
    await blockUser(phone, 'groserías');
    await sendText(phone, RESPONSES.blockedNow);
    await notifyBlockedUser(phone, 'groserías', newCount);
  } else {
    await sendText(phone, RESPONSES.groseryWarning);
  }
}

module.exports = { handleMessage };
