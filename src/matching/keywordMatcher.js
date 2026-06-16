'use strict';

const { normalizeText } = require('./normalizer');

const SNIPPET_RADIUS = 120;

/**
 * Busca palabras clave en las páginas extraídas de un PDF.
 * @param {Array<{ pageNumber: number, text: string }>} pages
 * @param {Array<{ category: string, value: string }>} keywords
 * @returns {Array<{ pageNumber: number, keyword: string, category: string, snippet: string }>}
 */
function findKeywordMatches(pages, keywords) {
  const matches = [];

  for (const page of pages) {
    const normalizedPage = normalizeText(page.text);

    for (const kw of keywords) {
      const normalizedKw = normalizeText(kw.value);
      const idx = normalizedPage.indexOf(normalizedKw);

      if (idx !== -1) {
        matches.push({
          pageNumber: page.pageNumber,
          keyword: kw.value,
          category: kw.category,
          snippet: _buildSnippet(page.text, idx, normalizedKw.length),
        });
      }
    }
  }

  return matches;
}

function _buildSnippet(originalText, idx, kwLen) {
  const start = Math.max(0, idx - SNIPPET_RADIUS);
  const end = Math.min(originalText.length, idx + kwLen + SNIPPET_RADIUS);
  return `...${originalText.slice(start, end)}...`;
}

module.exports = { findKeywordMatches };
