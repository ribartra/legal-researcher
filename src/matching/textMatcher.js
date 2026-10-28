'use strict';

const { normalizeText } = require('./normalizer');

/**
 * Devuelve los términos presentes en un texto sin depender de tildes o mayúsculas.
 * @param {string} text
 * @param {string[]} keywords
 * @returns {string[]}
 */
function findTextKeywords(text, keywords, { wholeWords = false } = {}) {
  const normalizedText = normalizeText(text || '');
  return keywords.filter(keyword => {
    const term = normalizeText(keyword);
    if (!wholeWords) return normalizedText.includes(term);
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u').test(normalizedText);
  });
}

module.exports = { findTextKeywords };
