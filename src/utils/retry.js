'use strict';

const { logger } = require('./logger');

/**
 * Reintenta una función async hasta maxRetries veces.
 * @param {() => Promise<any>} fn
 * @param {number} maxRetries
 * @param {number} delayMs
 */
async function withRetry(fn, maxRetries = 3, delayMs = 3000) {
  let lastErr;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      logger.warn(`Retry ${attempt}/${maxRetries} failed: ${err.message}`);
      if (attempt < maxRetries) await _sleep(delayMs);
    }
  }
  throw lastErr;
}

function _sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

module.exports = { withRetry };
