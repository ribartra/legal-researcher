'use strict';

async function sendWebhook(webhookUrl, event, {
  secret = process.env.WEBHOOK_SECRET,
  maxRetries = Number(process.env.WEBHOOK_MAX_RETRIES) || 3,
  retryDelayMs = Number(process.env.WEBHOOK_RETRY_DELAY_MS) || 1_000,
} = {}) {
  if (!webhookUrl) return;
  validateWebhookUrl(webhookUrl);
  if (!secret) throw new Error('WEBHOOK_SECRET no configurado');

  const body = JSON.stringify(event);
  const signature = signWebhookPayload(body, secret);
  let lastError;

  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    try {
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-legal-researcher-signature': signature,
        },
        body,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return;
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries) await _delay(retryDelayMs * attempt);
    }
  }

  throw new Error(`Webhook falló después de ${maxRetries} intentos: ${lastError.message}`);
}

function signWebhookPayload(body, secret) {
  return secret;
}

function validateWebhookUrl(webhookUrl) {
  const url = new URL(webhookUrl);
  if (url.protocol !== 'https:') {
    throw new Error('webhookUrl debe usar HTTPS');
  }
}

function _delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

module.exports = { sendWebhook, signWebhookPayload, validateWebhookUrl };
