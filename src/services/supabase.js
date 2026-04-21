const { createClient } = require('@supabase/supabase-js');
const { config } = require('../config');
const logger = require('../utils/logger');

const supabase = createClient(config.supabase.url, config.supabase.apiKey);

// ─── LISTA NEGRA ────────────────────────────────────────────────────────────

async function isBlocked(phone) {
  const { data, error } = await supabase
    .from('lista_negra')
    .select('numero_wa')
    .eq('numero_wa', phone)
    .maybeSingle();

  if (error) {
    logger.error('Error consultando lista_negra', { phone, error: error.message });
    return false;
  }
  return !!data;
}

async function blockUser(phone, motivo = 'infracciones') {
  const { error } = await supabase
    .from('lista_negra')
    .upsert({ numero_wa: phone, motivo, created_at: new Date().toISOString() });

  if (error) {
    logger.error('Error bloqueando usuario', { phone, error: error.message });
    throw error;
  }
  logger.info('Usuario bloqueado', { phone, motivo });
}

// ─── CONVERSACIONES (CONTEXTO) ───────────────────────────────────────────────

async function loadConversation(phone) {
  const { data, error } = await supabase
    .from('conversaciones')
    .select('id, mensajes, updated_at')
    .eq('numero_wa', phone)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    logger.error('Error cargando conversación', { phone, error: error.message });
    return null;
  }
  return data;
}

async function saveConversation(phone, mensajes) {
  const existing = await loadConversation(phone);

  if (existing) {
    const { error } = await supabase
      .from('conversaciones')
      .update({ mensajes, updated_at: new Date().toISOString() })
      .eq('id', existing.id);

    if (error) logger.error('Error actualizando conversación', { phone, error: error.message });
  } else {
    const { error } = await supabase
      .from('conversaciones')
      .insert({ numero_wa: phone, mensajes, updated_at: new Date().toISOString() });

    if (error) logger.error('Error insertando conversación', { phone, error: error.message });
  }
}

// ─── INFRACCIONES ───────────────────────────────────────────────────────────

async function getInfractionCount(phone) {
  const { data, error } = await supabase
    .from('contador_infracciones')
    .select('contador')
    .eq('numero_wa', phone)
    .maybeSingle();

  if (error) {
    logger.error('Error obteniendo contador_infracciones', { phone, error: error.message });
    return 0;
  }
  return data?.contador || 0;
}

async function incrementInfraction(phone) {
  const current = await getInfractionCount(phone);
  const next = current + 1;

  const { error } = await supabase
    .from('contador_infracciones')
    .upsert({ numero_wa: phone, contador: next, updated_at: new Date().toISOString() });

  if (error) logger.error('Error incrementando infracción', { phone, error: error.message });
  return next;
}

// ─── GROSERÍAS ───────────────────────────────────────────────────────────────

async function getGroseryCount(phone) {
  const { data, error } = await supabase
    .from('contador_groserias')
    .select('contador')
    .eq('numero_wa', phone)
    .maybeSingle();

  if (error) {
    logger.error('Error obteniendo contador_groserias', { phone, error: error.message });
    return 0;
  }
  return data?.contador || 0;
}

async function incrementGrosery(phone) {
  const current = await getGroseryCount(phone);
  const next = current + 1;

  const { error } = await supabase
    .from('contador_groserias')
    .upsert({ numero_wa: phone, contador: next, updated_at: new Date().toISOString() });

  if (error) logger.error('Error incrementando grosería', { phone, error: error.message });
  return next;
}

// ─── CARRITO ─────────────────────────────────────────────────────────────────

async function getCart(phone) {
  const { data, error } = await supabase
    .from('carrito')
    .select('*')
    .eq('NUMERO_WA', phone);

  if (error) {
    logger.error('Error obteniendo carrito', { phone, error: error.message });
    return [];
  }
  return data || [];
}

async function addToCart(phone, productoId, cantidad, nombre, precio) {
  // Si ya existe, actualizar cantidad
  const { data: existing } = await supabase
    .from('carrito')
    .select('id, cantidad')
    .eq('NUMERO_WA', phone)
    .eq('producto_id', productoId)
    .maybeSingle();

  if (existing) {
    const { error } = await supabase
      .from('carrito')
      .update({ cantidad: existing.cantidad + cantidad, TIMESTAMP: new Date().toISOString() })
      .eq('id', existing.id);
    if (error) throw error;
  } else {
    const { error } = await supabase.from('carrito').insert({
      NUMERO_WA: phone,
      producto_id: productoId,
      cantidad,
      nombre_producto: nombre,
      precio_unitario: precio,
      TIMESTAMP: new Date().toISOString(),
    });
    if (error) throw error;
  }
}

async function removeFromCart(phone, productoId) {
  const { error } = await supabase
    .from('carrito')
    .delete()
    .eq('NUMERO_WA', phone)
    .eq('producto_id', productoId);

  if (error) throw error;
}

async function clearCart(phone) {
  const { error } = await supabase.from('carrito').delete().eq('NUMERO_WA', phone);
  if (error) throw error;
}

// ─── PEDIDOS ─────────────────────────────────────────────────────────────────

async function savePedido(phone, nombre, items, total) {
  const { data, error } = await supabase
    .from('pedidos')
    .insert({
      numero_wa: phone,
      nombre_cliente: nombre,
      items: JSON.stringify(items),
      total,
      estado: 'pendiente',
      created_at: new Date().toISOString(),
    })
    .select()
    .single();

  if (error) throw error;
  return data;
}

// ─── PRODUCTOS ───────────────────────────────────────────────────────────────

async function searchProducts(query) {
  const { data, error } = await supabase
    .from('productos')
    .select('*')
    .or(`nombre.ilike.%${query}%,descripcion.ilike.%${query}%,categoria.ilike.%${query}%`)
    .eq('activo', true)
    .limit(10);

  if (error) {
    logger.error('Error buscando productos', { query, error: error.message });
    return [];
  }
  return data || [];
}

async function getProductById(id) {
  const { data, error } = await supabase
    .from('productos')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error) return null;
  return data;
}

async function getFAQ() {
  const { data, error } = await supabase
    .from('faq')
    .select('pregunta, respuesta')
    .eq('activo', true);

  if (error) return [];
  return data || [];
}

module.exports = {
  isBlocked,
  blockUser,
  loadConversation,
  saveConversation,
  getInfractionCount,
  incrementInfraction,
  getGroseryCount,
  incrementGrosery,
  getCart,
  addToCart,
  removeFromCart,
  clearCart,
  savePedido,
  searchProducts,
  getProductById,
  getFAQ,
};
