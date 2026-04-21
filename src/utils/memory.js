const { config } = require('../config');
const logger = require('./logger');

// Map<phone, { messages: Array, lastActivity: Date }>
const sessionStore = new Map();

// Limpiar sesiones inactivas cada 30 minutos
const SESSION_TTL_MS = 60 * 60 * 1000; // 1 hora
setInterval(() => {
  const now = Date.now();
  for (const [phone, session] of sessionStore.entries()) {
    if (now - session.lastActivity.getTime() > SESSION_TTL_MS) {
      sessionStore.delete(phone);
      logger.debug('Sesión expirada eliminada', { phone });
    }
  }
}, 30 * 60 * 1000);

/**
 * Obtiene o crea una sesión para el teléfono
 */
function getSession(phone) {
  if (!sessionStore.has(phone)) {
    sessionStore.set(phone, { messages: [], lastActivity: new Date() });
  }
  return sessionStore.get(phone);
}

/**
 * Agrega un mensaje a la memoria de sesión
 * @param {string} phone
 * @param {'user'|'assistant'} role
 * @param {string} content
 */
function addMessage(phone, role, content) {
  const session = getSession(phone);
  session.messages.push({ role, content });
  session.lastActivity = new Date();

  // Mantener solo los últimos N mensajes
  const max = config.memory.maxMessages;
  if (session.messages.length > max) {
    session.messages = session.messages.slice(-max);
  }
}

/**
 * Retorna el historial de mensajes para pasar a un LLM
 */
function getHistory(phone) {
  return getSession(phone).messages;
}

/**
 * Limpia la sesión de un teléfono
 */
function clearSession(phone) {
  sessionStore.delete(phone);
}

/**
 * Retorna resumen textual del contexto para clasificación
 */
function getContextSummary(phone) {
  const history = getHistory(phone);
  if (history.length === 0) return '';
  return history
    .slice(-4)
    .map((m) => `${m.role === 'user' ? 'Cliente' : 'Valentina'}: ${m.content}`)
    .join('\n');
}

module.exports = { addMessage, getHistory, clearSession, getContextSummary };
