'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { fetchBuffer } = require('../utils/http');

/**
 * Descarga un PDF desde una URL y lo guarda en destDir.
 * @param {string} url
 * @param {string} destDir
 * @returns {Promise<{ localPath: string, sha256: string }>}
 */
async function downloadPdf(url, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const { buffer, finalUrl, headers } = await fetchBuffer(url, {
    headers: { accept: 'application/pdf,*/*' },
  });

  const sha256 = _hashBuffer(buffer);
  const filename = _buildFilename(url, finalUrl, headers, sha256);
  const localPath = path.join(destDir, filename);
  fs.writeFileSync(localPath, buffer);

  return { localPath, sha256 };
}

function _buildFilename(originalUrl, finalUrl, headers, sha256) {
  const disposition = headers['content-disposition'];
  const fromHeader = disposition && disposition.match(/filename\*?=(?:UTF-8'')?("?)([^";]+)\1/i);
  const rawName = fromHeader ? decodeURIComponent(fromHeader[2]) : path.basename(new URL(finalUrl || originalUrl).pathname);
  const safeBase = (rawName || `document-${sha256.slice(0, 12)}.pdf`)
    .replace(/[^\w.\-()]+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (/\.pdf$/i.test(safeBase)) return safeBase;
  return `${safeBase || `document-${sha256.slice(0, 12)}`}.pdf`;
}

function _hashBuffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

module.exports = { downloadPdf };
