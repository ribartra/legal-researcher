'use strict';

const fs = require('fs');
const path = require('path');
const { downloadPdf } = require('../downloader/pdfDownloader');
const { createRun, finalizeRun, insertDocument, insertMatch, updateRunStatus } = require('../storage/repository');
const { logger } = require('../utils/logger');

class LegalPeruvianScrapper {
  /**
   * @param {object} options
   * @param {import('../sources/elPeruano.adapter')} [options.elPeruanoAdapter]
   * @param {import('../sources/osiptel.adapter')} [options.osiptelAdapter]
   * @param {string[]} [options.sources] - nombres de fuentes a ejecutar; vacío = todas
   */
  constructor({
    elPeruanoAdapter,
    osiptelAdapter,
    sources = [],
    downloadDir = process.env.DOWNLOAD_DIR || './data/downloads',
    onDocumentReady = async () => {},
  } = {}) {
    this.adapters = [];
    if (elPeruanoAdapter) this.adapters.push(elPeruanoAdapter);
    if (osiptelAdapter) this.adapters.push(osiptelAdapter);
    this.activeSources = sources.filter(Boolean);
    this.downloadDir = downloadDir;
    this.onDocumentReady = onDocumentReady;
  }

  /**
   * Ejecuta el ciclo completo de scraping para una fecha dada.
   * @param {string} date - formato YYYY-MM-DD
   * @returns {Promise<{ documents: object[], matches: object[], errors: string[] }>}
   */
  async run(date, { runId: requestedRunId } = {}) {
    const documents = [];
    const matches = [];
    const errors = [];
    const processedDocuments = [];
    const adapters = this._resolveAdapters();
    const runId = requestedRunId || createRun(date, { sources: adapters.map(adapter => adapter.name) });
    if (requestedRunId) updateRunStatus(runId, 'running');
    this._prepareSourceDirectories(date, adapters);

    for (const adapter of adapters) {
      try {
        logger.info(`Recolectando fuente ${adapter.name}`);
        const docs = await adapter.collectDailyDocuments(date);
        documents.push(...docs);
        logger.info(`Fuente ${adapter.name}: ${docs.length} documentos candidatos`);
      } catch (err) {
        errors.push(`[${adapter.name}] ${err.message}`);
      }
    }

    for (const doc of this._dedupeDocuments(documents)) {
      try {
        const processed = await this._processDocument(doc, date);
        processedDocuments.push(processed.document);
        const documentId = insertDocument(runId, processed.document);

        for (const match of processed.matches) {
          insertMatch(documentId, match);
        }

        matches.push(...processed.matches);
        await this.onDocumentReady({ documentId, document: processed.document });
      } catch (err) {
        errors.push(`[doc:${doc.title}] ${err.message}`);
      }
    }

    finalizeRun(runId, {
      totalDocuments: processedDocuments.length,
      totalMatches: matches.length,
      errorMessage: errors.length ? errors.join('\n') : null,
    });

    return { documents: processedDocuments, matches, errors, runId };
  }

  _resolveAdapters() {
    if (this.activeSources.length === 0) return this.adapters;
    return this.adapters.filter(a => this.activeSources.includes(a.name));
  }

  _prepareSourceDirectories(date, adapters) {
    for (const adapter of adapters) {
      fs.mkdirSync(path.resolve(this.downloadDir, date, adapter.name), { recursive: true });
    }
  }

  /**
   * Descarga el PDF y registra los términos que coincidieron en el subtítulo de origen.
   * @param {object} doc
   * @returns {Promise<object[]>} lista de coincidencias
   */
  async _processDocument(doc, date) {
    if (!doc.pdfUrl && !doc.bookletUrl) {
      throw new Error('Documento sin pdfUrl/bookletUrl');
    }

    const source = doc.source || 'UNKNOWN';
    const destDir = path.resolve(this.downloadDir, date, source);
    const { localPath, sha256 } = await downloadPdf(doc.pdfUrl || doc.bookletUrl, destDir);
    const document = {
      ...doc,
      localPath,
      sha256,
      status: 'processed',
    };

    return {
      document,
      matches: (document.rawMetadata?.sourceMatches || []).map(keyword => ({
        keyword,
        category: 'source_subtitle',
        pageNumber: null,
        snippet: document.rawMetadata?.summary || document.title,
        source: document.source,
        title: document.title,
        publicationDate: document.publicationDate,
        detailUrl: document.detailUrl,
        pdfUrl: document.pdfUrl,
        localPath,
      })),
    };
  }

  _dedupeDocuments(documents) {
    const seen = new Set();
    return documents.filter(doc => {
      const key = [doc.source, doc.publicationDate, doc.title, doc.pdfUrl || doc.detailUrl].join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
}

module.exports = { LegalPeruvianScrapper };
