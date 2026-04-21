const OpenAI = require('openai');
const FormData = require('form-data');
const axios = require('axios');
const { config } = require('../config');
const logger = require('../utils/logger');

const openai = new OpenAI({ apiKey: config.openai.apiKey });

const CATEGORIES = ['catalogo', 'pedidos', 'saludo', 'offtopic', 'infraccion', 'groseria'];

const CLASSIFY_SYSTEM = `Eres un clasificador de mensajes para una tienda de ropa WhatsApp (GRUPO GH).
Clasifica el mensaje del usuario en UNA de estas categorías:
- catalogo: preguntas sobre productos, precios, disponibilidad, tallas, colores, imágenes
- pedidos: quiere comprar, agregar al carrito, ver carrito, confirmar pedido, eliminar del carrito
- saludo: saludo inicial, hola, buenos días, etc.
- offtopic: tema no relacionado con la tienda
- infraccion: amenazas, contenido inapropiado, spam, intentos de engaño
- groseria: insultos, lenguaje vulgar, ofensivo

Responde SOLO con la palabra de la categoría en minúsculas, sin explicación.`;

/**
 * Clasifica el mensaje en una de las 6 categorías
 */
async function classify(message, context = '') {
  try {
    const userContent = context
      ? `Contexto previo:\n${context}\n\nMensaje actual: ${message}`
      : message;

    const response = await openai.chat.completions.create(
      {
        model: config.openai.classifyModel,
        messages: [
          { role: 'system', content: CLASSIFY_SYSTEM },
          { role: 'user', content: userContent },
        ],
        max_tokens: 20,
        temperature: 0,
      },
      { timeout: config.timeouts.openai }
    );

    const category = response.choices[0].message.content.trim().toLowerCase();
    const valid = CATEGORIES.includes(category) ? category : 'offtopic';
    logger.debug('Clasificación', { message: message.slice(0, 50), category: valid });
    return valid;
  } catch (err) {
    logger.error('Error clasificando mensaje', { error: err.message });
    return 'offtopic';
  }
}

/**
 * Agente de pedidos con historial de conversación
 */
async function ordersAgent(phone, message, history, tools) {
  const ORDERS_SYSTEM = `Eres Valentina, asistente de ventas de GRUPO GH, tienda de ropa.
Tu función es ayudar al cliente a gestionar su carrito de compras.
Responde siempre en español, de forma amable y concisa.
Usa emojis moderadamente.

Acciones disponibles:
- Ver carrito: muestra los productos y subtotal
- Agregar producto: usa la herramienta add_to_cart
- Eliminar producto: usa la herramienta remove_from_cart
- Confirmar pedido: usa la herramienta confirm_order cuando el cliente diga que quiere confirmar/pagar

Formato de carrito: emoji + nombre + cantidad + precio unitario + subtotal por item
Al final muestra TOTAL.`;

  const messages = [
    { role: 'system', content: ORDERS_SYSTEM },
    ...history,
    { role: 'user', content: message },
  ];

  try {
    const response = await openai.chat.completions.create(
      {
        model: config.openai.ordersModel,
        messages,
        tools,
        tool_choice: 'auto',
        max_tokens: 800,
        temperature: 0.3,
      },
      { timeout: config.timeouts.openai }
    );

    return response.choices[0];
  } catch (err) {
    logger.error('Error en agente pedidos', { phone, error: err.message });
    throw err;
  }
}

/**
 * Verifica si una imagen es ropa usando GPT Vision
 * @param {Buffer} imageBuffer
 * @param {string} mimeType
 * @returns {boolean}
 */
async function isClothingImage(imageBuffer, mimeType) {
  try {
    const base64 = imageBuffer.toString('base64');
    const response = await openai.chat.completions.create(
      {
        model: config.openai.visionModel,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'Esta imagen, ¿muestra ropa, prendas de vestir, accesorios de moda o productos textiles? Responde solo "SI" o "NO".',
              },
              {
                type: 'image_url',
                image_url: { url: `data:${mimeType};base64,${base64}` },
              },
            ],
          },
        ],
        max_tokens: 5,
        temperature: 0,
      },
      { timeout: config.timeouts.openai }
    );

    const answer = response.choices[0].message.content.trim().toUpperCase();
    return answer.startsWith('S');
  } catch (err) {
    logger.error('Error validando imagen con GPT Vision', { error: err.message });
    return false;
  }
}

/**
 * Transcribe audio usando Whisper
 * @param {Buffer} audioBuffer
 * @param {string} mimeType
 * @returns {string}
 */
async function transcribeAudio(audioBuffer, mimeType) {
  try {
    // Whisper acepta File-like objects
    const { toFile } = require('openai');
    const extension = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('mp4') ? 'mp4' : 'mp3';
    const file = await toFile(audioBuffer, `audio.${extension}`, { type: mimeType });

    const transcription = await openai.audio.transcriptions.create({
      file,
      model: config.openai.whisperModel,
      language: 'es',
    });

    logger.debug('Audio transcripto', { chars: transcription.text.length });
    return transcription.text;
  } catch (err) {
    logger.error('Error transcribiendo audio', { error: err.message });
    throw err;
  }
}

module.exports = { classify, ordersAgent, isClothingImage, transcribeAudio };
