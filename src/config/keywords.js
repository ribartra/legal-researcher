'use strict';

const fs = require('fs');
const path = require('path');
const yaml = require('yaml');

/**
 * Carga keywords.yml y devuelve un array plano de { category, value }.
 * @returns {Array<{ category: string, value: string }>}
 */
function loadKeywords() {
  const filePath = path.resolve(process.cwd(), 'config', 'keywords.yml');
  const raw = yaml.parse(fs.readFileSync(filePath, 'utf8'));

  const flat = [];
  for (const [category, terms] of Object.entries(raw.keywords || {})) {
    for (const value of terms) {
      flat.push({ category, value });
    }
  }
  return flat;
}

module.exports = { loadKeywords };
