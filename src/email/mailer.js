'use strict';

const aldeamo = require('./providers/aldeamo');
const smtp = require('./providers/smtp');
const { logger } = require('../utils/logger');

// Orden de preferencia: Aldeamo por defecto, SMTP como alternativa.
// El proveedor activo es el primero cuyas credenciales estén presentes.
const PROVIDERS = [aldeamo, smtp];

/** Selecciona el primer proveedor configurado, o null si no hay ninguno. */
function selectProvider() {
  return PROVIDERS.find(provider => provider.isConfigured()) || null;
}

function isMailConfigured() {
  return Boolean(selectProvider() && process.env.MAIL_FROM && process.env.MAIL_TO);
}

/**
 * Envía el reporte diario por correo usando el proveedor configurado.
 * @param {object} params
 * @param {string} params.subject
 * @param {string} params.html
 * @param {string[]} [params.attachments] - rutas locales de archivos a adjuntar
 * @returns {Promise<{ skipped: boolean, provider: string|null }>}
 */
async function sendReport({ subject, html, attachments = [] }) {
  const provider = selectProvider();
  if (!provider) {
    logger.warn('Ningún proveedor de correo configurado: se omite el envío.');
    return { skipped: true, provider: null };
  }

  logger.debug(`Enviando correo vía proveedor "${provider.name}".`);
  await provider.send({
    subject,
    html,
    attachments,
    from: process.env.MAIL_FROM,
    to: process.env.MAIL_TO,
  });
  return { skipped: false, provider: provider.name };
}

module.exports = { isMailConfigured, sendReport, selectProvider, PROVIDERS };
