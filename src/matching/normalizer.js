'use strict';

/**
 * Normaliza texto para comparación: minúsculas, sin tildes, espacios simples.
 * @param {string} input
 * @returns {string}
 */
function normalizeText(input) {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

module.exports = { normalizeText };
