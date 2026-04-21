const { ordersAgent } = require('../services/openai');
const {
  getCart,
  addToCart,
  removeFromCart,
  clearCart,
  savePedido,
  getProductById,
  searchProducts,
} = require('../services/supabase');
const { sendText } = require('../services/whatsapp');
const { notifyNewOrder } = require('../services/email');
const { addMessage, getHistory } = require('../utils/memory');
const logger = require('../utils/logger');

// ─── TOOLS para OpenAI ───────────────────────────────────────────────────────

const ORDERS_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'ver_carrito',
      description: 'Muestra los productos actuales en el carrito del cliente con precios y subtotal',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'agregar_producto',
      description: 'Agrega un producto al carrito del cliente',
      parameters: {
        type: 'object',
        properties: {
          producto_id: { type: 'string', description: 'ID del producto' },
          nombre: { type: 'string', description: 'Nombre del producto' },
          cantidad: { type: 'number', description: 'Cantidad a agregar' },
          precio: { type: 'number', description: 'Precio unitario' },
        },
        required: ['producto_id', 'nombre', 'cantidad', 'precio'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'buscar_producto_para_carrito',
      description: 'Busca un producto por nombre para obtener su ID y precio antes de agregarlo',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Nombre o descripción del producto' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'eliminar_producto',
      description: 'Elimina un producto del carrito',
      parameters: {
        type: 'object',
        properties: {
          producto_id: { type: 'string', description: 'ID del producto a eliminar' },
        },
        required: ['producto_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'confirmar_pedido',
      description: 'Confirma y finaliza el pedido, guardándolo en el sistema',
      parameters: {
        type: 'object',
        properties: {
          nombre_cliente: { type: 'string', description: 'Nombre del cliente para el pedido' },
        },
        required: ['nombre_cliente'],
      },
    },
  },
];

// ─── EJECUTAR TOOLS ──────────────────────────────────────────────────────────

async function executeTool(phone, name, args) {
  logger.debug('Ejecutando tool pedidos', { phone, name, args });

  if (name === 'ver_carrito') {
    const items = await getCart(phone);
    if (items.length === 0) return { message: 'El carrito está vacío', items: [] };
    const total = items.reduce((sum, i) => sum + i.cantidad * (i.precio_unitario || 0), 0);
    return { items, total, count: items.length };
  }

  if (name === 'buscar_producto_para_carrito') {
    const products = await searchProducts(args.query);
    return { products: products.slice(0, 5) };
  }

  if (name === 'agregar_producto') {
    await addToCart(phone, args.producto_id, args.cantidad, args.nombre, args.precio);
    const cart = await getCart(phone);
    const total = cart.reduce((sum, i) => sum + i.cantidad * (i.precio_unitario || 0), 0);
    return { success: true, message: `${args.nombre} agregado al carrito`, cart_total: total };
  }

  if (name === 'eliminar_producto') {
    await removeFromCart(phone, args.producto_id);
    return { success: true, message: 'Producto eliminado del carrito' };
  }

  if (name === 'confirmar_pedido') {
    const items = await getCart(phone);
    if (items.length === 0) return { success: false, message: 'El carrito está vacío' };

    const total = items.reduce((sum, i) => sum + i.cantidad * (i.precio_unitario || 0), 0);
    const pedido = await savePedido(phone, args.nombre_cliente, items, total);
    await clearCart(phone);
    await notifyNewOrder(phone, args.nombre_cliente, items, total, pedido.id);

    return {
      success: true,
      pedido_id: pedido.id,
      total,
      items_count: items.length,
    };
  }

  return { error: 'Herramienta no reconocida' };
}

// ─── HANDLER PRINCIPAL ───────────────────────────────────────────────────────

async function handleOrders(phone, message, clientName) {
  logger.info('Iniciando flujo pedidos', { phone });

  const history = getHistory(phone);

  let choice = await ordersAgent(phone, message, history, ORDERS_TOOLS);
  let responseText = '';
  let iterations = 0;
  const maxIterations = 8;

  // Loop de tool calls
  while (iterations++ < maxIterations) {
    if (choice.finish_reason === 'stop' || choice.finish_reason === 'length') {
      responseText = choice.message.content || '';
      break;
    }

    if (choice.finish_reason === 'tool_calls') {
      const toolCalls = choice.message.tool_calls || [];
      const toolResults = [];

      for (const tc of toolCalls) {
        const args = JSON.parse(tc.function.arguments || '{}');
        // Si confirmar_pedido no tiene nombre, usar el del cliente de WhatsApp
        if (tc.function.name === 'confirmar_pedido' && !args.nombre_cliente) {
          args.nombre_cliente = clientName || 'Cliente';
        }
        const result = await executeTool(phone, tc.function.name, args);
        toolResults.push({
          tool_call_id: tc.id,
          role: 'tool',
          content: JSON.stringify(result),
        });
      }

      // Continuar con los resultados de las tools
      const updatedHistory = [
        ...history,
        { role: 'user', content: message },
        choice.message,
        ...toolResults,
      ];

      const { ordersAgent: agent } = require('../services/openai');
      choice = await agent(phone, '', updatedHistory, ORDERS_TOOLS);
    } else {
      responseText = choice.message?.content || 'Ocurrió un error procesando tu pedido.';
      break;
    }
  }

  // Guardar en memoria
  addMessage(phone, 'user', message);
  addMessage(phone, 'assistant', responseText);

  await sendText(phone, responseText);
  logger.info('Respuesta pedidos enviada', { phone });
}

module.exports = { handleOrders };
