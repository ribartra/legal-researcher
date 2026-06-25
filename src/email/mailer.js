'use strict';

const aldeamo = require('./providers/aldeamo');
const smtp = require('./providers/smtp');
const { logger } = require('../utils/logger');

// Orden de preferencia: Aldeamo por defecto, SMTP como alternativa.
// El proveedor activo es el primero cuyas credenciales estén presentes.
const PROVIDERS = [aldeamo, smtp];
const DEFAULT_MAIL_MAX_ATTEMPTS = 3;
const DEFAULT_MAIL_RETRY_INITIAL_DELAY_MS = 5_000;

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
  await _sendWithRetry(() => provider.send({
    subject,
    html,
    attachments,
    from: process.env.MAIL_FROM,
    to: process.env.MAIL_TO,
  }), {
    providerName: provider.name,
    maxAttempts: Number(process.env.MAIL_MAX_ATTEMPTS) || DEFAULT_MAIL_MAX_ATTEMPTS,
    initialDelayMs: Number(process.env.MAIL_RETRY_INITIAL_DELAY_MS) || DEFAULT_MAIL_RETRY_INITIAL_DELAY_MS,
  });
  return { skipped: false, provider: provider.name };
}

async function _sendWithRetry(send, { providerName, maxAttempts, initialDelayMs }) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await send();
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts) break;

      const delayMs = initialDelayMs * (2 ** (attempt - 1));
      logger.warn(`Correo vía ${providerName} falló en intento ${attempt}/${maxAttempts}: ${err.message}. Reintento en ${delayMs}ms.`);
      await _delay(delayMs);
    }
  }
  throw lastError;
}

function _delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

module.exports = { _sendWithRetry, isMailConfigured, sendReport, selectProvider, PROVIDERS };
