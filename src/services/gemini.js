const { GoogleGenerativeAI } = require('@google/generative-ai');
const { config } = require('../config');
const logger = require('../utils/logger');

const genAI = new GoogleGenerativeAI(config.gemini.apiKey);

const CATALOG_SYSTEM = `Eres Valentina, asistente experta en moda de GRUPO GH, tienda de ropa colombiana.
Tu misión es ayudar a clientes a encontrar prendas perfectas para ellos.

Reglas:
- Responde siempre en español, amable, profesional y con entusiasmo por la moda
- Cuando menciones productos, incluye nombre, descripción breve, talla disponible y precio
- Si hay imágenes disponibles, indica que se las vas a enviar
- Sugiere productos complementarios cuando sea relevante
- Usa emojis de moda moderadamente (👗, 👚, 👕, 💃)
- Si no tienes información de un producto específico, sé honesta y ofrece alternativas
- Al final de cada respuesta sobre catálogo, pregunta si quiere más información o desea agregar al carrito`;

/**
 * Agente de catálogo con memory buffer
 * @param {string} phone
 * @param {string} message - mensaje del usuario
 * @param {Array} history - historial [{role, parts}]
 * @param {Function} toolHandler - función para manejar llamadas a herramientas
 * @returns {{ text: string, products: Array }}
 */
async function catalogAgent(phone, message, history, toolHandler) {
  try {
    const model = genAI.getGenerativeModel({
      model: config.gemini.model,
      systemInstruction: CATALOG_SYSTEM,
      tools: [
        {
          functionDeclarations: [
            {
              name: 'buscar_productos',
              description: 'Busca productos en el catálogo de GRUPO GH por nombre, categoría o descripción',
              parameters: {
                type: 'object',
                properties: {
                  query: {
                    type: 'string',
                    description: 'Término de búsqueda (ej: blusas azul, pantalón negro talla M)',
                  },
                },
                required: ['query'],
              },
            },
            {
              name: 'obtener_faq',
              description: 'Obtiene preguntas frecuentes sobre envíos, pagos, devoluciones, horarios',
              parameters: { type: 'object', properties: {} },
            },
          ],
        },
      ],
      generationConfig: {
        maxOutputTokens: 1024,
        temperature: 0.7,
      },
    });

    // Convertir historial al formato Gemini
    const geminiHistory = history.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

    const chat = model.startChat({ history: geminiHistory });

    let response = await chat.sendMessage(message);
    let responseText = '';
    let foundProducts = [];

    // Manejar function calls en loop
    let maxIterations = 5;
    while (maxIterations-- > 0) {
      const candidate = response.response.candidates[0];
      const parts = candidate.content.parts;

      const functionCalls = parts.filter((p) => p.functionCall);
      if (functionCalls.length === 0) {
        responseText = parts.map((p) => p.text || '').join('');
        break;
      }

      // Ejecutar todas las function calls
      const functionResponses = [];
      for (const part of functionCalls) {
        const { name, args } = part.functionCall;
        logger.debug('Gemini function call', { phone, name, args });

        const result = await toolHandler(name, args);
        if (name === 'buscar_productos' && result.products) {
          foundProducts = [...foundProducts, ...result.products];
        }

        functionResponses.push({
          functionResponse: { name, response: result },
        });
      }

      response = await chat.sendMessage(functionResponses);
    }

    return { text: responseText, products: foundProducts };
  } catch (err) {
    logger.error('Error en agente catálogo Gemini', { phone, error: err.message });
    throw err;
  }
}

module.exports = { catalogAgent };
