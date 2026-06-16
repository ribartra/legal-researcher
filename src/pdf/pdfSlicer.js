'use strict';

const fs = require('fs');
const path = require('path');
const { PDFDocument } = require('pdf-lib');

/**
 * Genera un PDF recortado con las páginas indicadas.
 * @param {string} sourcePath - ruta al cuadernillo completo
 * @param {number[]} pageNumbers - páginas a extraer (1-indexed)
 * @param {string} destPath - ruta de salida
 * @returns {Promise<string>} ruta del archivo generado
 */
async function slicePdf(sourcePath, pageNumbers, destPath) {
  const uniquePages = [...new Set(pageNumbers)]
    .filter(Number.isInteger)
    .sort((a, b) => a - b);

  if (uniquePages.length === 0) {
    throw new Error('Debe indicar al menos una página para recortar');
  }

  const sourceBytes = fs.readFileSync(sourcePath);
  const sourcePdf = await PDFDocument.load(sourceBytes);
  const targetPdf = await PDFDocument.create();
  const pageCount = sourcePdf.getPageCount();
  const invalidPage = uniquePages.find(page => page < 1 || page > pageCount);

  if (invalidPage) {
    throw new Error(`Página fuera de rango: ${invalidPage}. El PDF tiene ${pageCount} páginas.`);
  }

  const copiedPages = await targetPdf.copyPages(sourcePdf, uniquePages.map(page => page - 1));
  for (const page of copiedPages) targetPdf.addPage(page);

  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, await targetPdf.save());
  return destPath;
}

module.exports = { slicePdf };
