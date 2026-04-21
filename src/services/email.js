const nodemailer = require('nodemailer');
const { google } = require('googleapis');
const { config } = require('../config');
const logger = require('../utils/logger');

function createTransporter() {
  const oauth2Client = new google.auth.OAuth2(
    config.email.clientId,
    config.email.clientSecret,
    'https://developers.google.com/oauthplayground'
  );

  oauth2Client.setCredentials({ refresh_token: config.email.refreshToken });

  return nodemailer.createTransport({
    service: 'gmail',
    auth: {
      type: 'OAuth2',
      user: config.email.user,
      clientId: config.email.clientId,
      clientSecret: config.email.clientSecret,
      refreshToken: config.email.refreshToken,
    },
  });
}

async function sendEmail(to, subject, html) {
  if (!config.email.clientId || !config.email.refreshToken) {
    logger.warn('Email no configurado, omitiendo envío', { to, subject });
    return;
  }

  try {
    const transporter = createTransporter();
    const result = await transporter.sendMail({
      from: `"Valentina Bot GH" <${config.email.user}>`,
      to,
      subject,
      html,
    });
    logger.info('Email enviado', { to, subject, messageId: result.messageId });
    return result;
  } catch (err) {
    logger.error('Error enviando email', { to, subject, error: err.message });
    // No lanzar — el email es secundario, no debe bloquear el flujo
  }
}

async function notifyNewOrder(phone, nombre, items, total, pedidoId) {
  const itemsHtml = items
    .map((i) => `<tr><td>${i.nombre_producto}</td><td>${i.cantidad}</td><td>$${i.precio_unitario}</td><td>$${i.cantidad * i.precio_unitario}</td></tr>`)
    .join('');

  await sendEmail(
    config.email.admin,
    `🛒 Nuevo Pedido #${pedidoId} - ${nombre}`,
    `
    <h2>Nuevo Pedido de GRUPO GH</h2>
    <p><strong>Cliente:</strong> ${nombre} (${phone})</p>
    <p><strong>Pedido #:</strong> ${pedidoId}</p>
    <table border="1" cellpadding="5">
      <thead><tr><th>Producto</th><th>Cantidad</th><th>Precio</th><th>Subtotal</th></tr></thead>
      <tbody>${itemsHtml}</tbody>
    </table>
    <p><strong>TOTAL: $${total}</strong></p>
    <p><em>Fecha: ${new Date().toLocaleString('es-CO')}</em></p>
    `
  );
}

async function notifyBlockedUser(phone, motivo, contador) {
  await sendEmail(
    config.email.admin,
    `🚫 Usuario Bloqueado - ${phone}`,
    `
    <h2>Usuario Bloqueado - GRUPO GH Bot</h2>
    <p><strong>Número:</strong> ${phone}</p>
    <p><strong>Motivo:</strong> ${motivo}</p>
    <p><strong>Contador infracciones:</strong> ${contador}</p>
    <p><em>Fecha: ${new Date().toLocaleString('es-CO')}</em></p>
    `
  );
}

module.exports = { sendEmail, notifyNewOrder, notifyBlockedUser };
