'use strict';

const { normalizeText } = require('./normalizer');

/**
 * Devuelve los términos presentes en un texto sin depender de tildes o mayúsculas.
 * @param {string} text
 * @param {string[]} keywords
 * @returns {string[]}
 */
function findTextKeywords(text, keywords) {
  const normalizedText = normalizeText(text || '');
  return keywords.filter(keyword => normalizedText.includes(normalizeText(keyword)));
}

module.exports = { findTextKeywords };
