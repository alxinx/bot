const { downloadMedia } = require('../services/whatsapp');
const { transcribeAudio, isClothingImage } = require('../services/openai');
const logger = require('../utils/logger');

/**
 * Procesa un mensaje de audio: descarga + transcribe con Whisper
 * @returns {string} texto transcripto
 */
async function processAudio(phone, audio) {
  logger.info('Procesando audio', { phone, mediaId: audio.id });

  const { buffer, mimeType } = await downloadMedia(audio.id);
  const text = await transcribeAudio(buffer, mimeType || 'audio/ogg');

  logger.info('Audio transcripto', { phone, preview: text.slice(0, 80) });
  return text;
}

/**
 * Procesa un mensaje de imagen: descarga + valida con GPT Vision
 * @returns {{ isClothing: boolean, buffer: Buffer, mimeType: string }}
 */
async function processImage(phone, image) {
  logger.info('Procesando imagen', { phone, mediaId: image.id });

  const { buffer, mimeType } = await downloadMedia(image.id);
  const clothing = await isClothingImage(buffer, mimeType || 'image/jpeg');

  logger.info('Validación imagen', { phone, isClothing: clothing });
  return { isClothing: clothing, buffer, mimeType };
}

module.exports = { processAudio, processImage };
