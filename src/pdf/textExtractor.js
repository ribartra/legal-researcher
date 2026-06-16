'use strict';

const pdfParse = require('pdf-parse');
const fs = require('fs');

/**
 * Extrae texto por página desde un PDF local.
 * @param {string} filePath
 * @returns {Promise<Array<{ pageNumber: number, text: string }>>}
 */
async function extractPages(filePath) {
  const buffer = fs.readFileSync(filePath);
  const pages = [];
  let pageNumber = 0;

  const parsed = await pdfParse(buffer, {
    pagerender(pageData) {
      return pageData.getTextContent().then(content => {
        pageNumber += 1;
        const text = content.items
          .map(i => i.str)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        pages.push({ pageNumber, text });
        return text;
      });
    },
  });

  if (pages.length === 0 && parsed.text) {
    return parsed.text
      .split(/\f|\n\s*\n\s*\n/g)
      .map((text, idx) => ({ pageNumber: idx + 1, text: text.replace(/\s+/g, ' ').trim() }))
      .filter(page => page.text.length > 0);
  }

  return pages;
}

module.exports = { extractPages };
