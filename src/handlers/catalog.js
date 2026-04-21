const { catalogAgent } = require('../services/gemini');
const { searchProducts, getFAQ } = require('../services/supabase');
const { sendTextWithImages } = require('../services/whatsapp');
const { addMessage, getHistory } = require('../utils/memory');
const logger = require('../utils/logger');

/**
 * Herramienta handler para Gemini function calls
 */
async function toolHandler(name, args) {
  if (name === 'buscar_productos') {
    const products = await searchProducts(args.query);
    return {
      products,
      total: products.length,
      message: products.length > 0
        ? `Encontrados ${products.length} productos`
        : 'No se encontraron productos con esos criterios',
    };
  }

  if (name === 'obtener_faq') {
    const faq = await getFAQ();
    return { faq };
  }

  return { error: 'Herramienta no reconocida' };
}

/**
 * Maneja el flujo completo de catálogo
 */
async function handleCatalog(phone, message) {
  logger.info('Iniciando flujo catálogo', { phone });

  const history = getHistory(phone);
  const { text, products } = await catalogAgent(phone, message, history, toolHandler);

  // Extraer URLs de imágenes de los productos encontrados
  const imageUrls = products
    .filter((p) => p.imagen_url)
    .slice(0, 3)
    .map((p) => p.imagen_url);

  // Guardar en memoria
  addMessage(phone, 'user', message);
  addMessage(phone, 'assistant', text);

  // Enviar respuesta
  if (imageUrls.length > 0) {
    await sendTextWithImages(phone, text, imageUrls);
  } else {
    const { sendText } = require('../services/whatsapp');
    await sendText(phone, text);
  }

  logger.info('Respuesta catálogo enviada', { phone, images: imageUrls.length });
}

module.exports = { handleCatalog };
