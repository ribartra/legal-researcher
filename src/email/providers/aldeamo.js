'use strict';

const { logger } = require('../../utils/logger');

const name = 'aldeamo';

// Contrato oficial verificado (workflow n8n "Aldeamo Email"):
//   POST https://api.ckpnd.com:5001/v1/email
//   Authorization: Bearer <token>
//   { to: [{ email }], from: { email, name }, replyTo: { email, name }, subject, body }
const DEFAULT_API_URL = 'https://api.ckpnd.com:5001/v1/email';
const DEFAULT_ADDRESS_NAME = 'Legal Researcher';

/** Configurado cuando existe el token de la API de Aldeamo. */
function isConfigured() {
  return Boolean(process.env.ALDEAMO_API_TOKEN);
}

function _recipients(to) {
  return String(to)
    .split(',')
    .map(value => value.trim())
    .filter(Boolean);
}

/** Convierte "Nombre <correo@dominio>" o "correo@dominio" en { email, name? }. */
function _parseAddress(value) {
  if (!value) return null;
  const match = String(value).match(/^\s*(.*?)\s*<\s*([^>]+)\s*>\s*$/);
  if (match) {
    const display = match[1].replace(/^["']|["']$/g, '').trim();
    const email = match[2].trim();
    return display ? { email, name: display } : { email };
  }
  return { email: String(value).trim() };
}

async function send({ subject, html, attachments = [], from, to }) {
  const url = process.env.ALDEAMO_API_URL || DEFAULT_API_URL;

  if (attachments.length) {
    logger.warn(`Aldeamo: ${attachments.length} adjunto(s) omitido(s); el cuerpo conserva los enlaces de descarga.`);
  }

  const fromAddress = _withName(_parseAddress(from));
  const payload = {
    to: _recipients(to).map(email => ({ email })),
    from: fromAddress,
    subject,
    body: html,
  };
  const replyTo = _withName(_parseAddress(process.env.MAIL_REPLY_TO) || fromAddress);
  if (replyTo) payload.replyTo = replyTo;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${process.env.ALDEAMO_API_TOKEN}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Aldeamo respondió HTTP ${response.status}${detail ? `: ${detail}` : ''}`);
  }
}

function _withName(address) {
  if (!address) return null;
  if (address.name) return address;
  return { ...address, name: DEFAULT_ADDRESS_NAME };
}

module.exports = { name, isConfigured, send };
