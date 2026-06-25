'use strict';

const fs = require('fs');
const path = require('path');
const { validateEnv } = require('../config/env');
const { isValidDate, todayLima } = require('../utils/date');
const { logger } = require('../utils/logger');
const { LegalPeruvianScrapper } = require('../engine/LegalPeruvianScrapper');
const { ElPeruanoAdapter } = require('../sources/elPeruano.adapter');
const { OsiptelAdapter } = require('../sources/osiptel.adapter');
const { buildDailyReport } = require('../report/reportBuilder');
const { isMailConfigured, sendReport } = require('../email/mailer');
const {
  createRun,
  finalizeRun,
  findActiveDuplicateRun,
  getRun,
  isPersistenceEnabled,
} = require('../storage/repository');
const { sendWebhook, validateWebhookUrl } = require('../webhook/client');

const ALL_SOURCES = ['EL_PERUANO', 'OSIPTEL'];

function submitLegalResearch(options = {}) {
  const request = normalizeRequest(options);
  const duplicate = findActiveDuplicateRun(request.date, request.sources);
  if (duplicate) {
    const error = new Error('Ya existe una ejecución activa para la fecha y fuentes solicitadas');
    error.code = 'RUN_ALREADY_ACTIVE';
    error.run = getRun(duplicate.id);
    throw error;
  }

  const runId = createRun(request.date, {
    status: 'queued',
    sources: request.sources,
    webhookUrl: request.webhookUrl,
    mailTo: process.env.MAIL_TO || null,
  });

  setImmediate(() => {
    runLegalResearch({ ...request, runId }).catch(err => {
      logger.error(`Run ${runId} terminó con error inesperado: ${err.message}`);
    });
  });

  return getRun(runId) || _transientRun(runId, request, 'queued');
}

async function runLegalResearch(options = {}) {
  validateEnv();
  const request = normalizeRequest(options);
  const startedAt = new Date();
  const runId = request.runId || createRun(request.date, {
    status: 'queued',
    sources: request.sources,
    webhookUrl: request.webhookUrl,
    mailTo: process.env.MAIL_TO || null,
  });
  const notify = event => _notify(request, { ...event, runId, timestamp: new Date().toISOString() });

  try {
    await notify({ event: 'RUN_STARTED', date: request.date, sources: request.sources });
    const scrapper = new LegalPeruvianScrapper({
      elPeruanoAdapter: new ElPeruanoAdapter(),
      osiptelAdapter: new OsiptelAdapter(),
      sources: request.sources,
      onDocumentReady: async ({ documentId, document }) => {
        await notify({
          event: 'DOCUMENT_READY',
          source: document.source,
          document: _publicDocument(documentId, runId, document),
        });
      },
    });
    const result = await scrapper.run(request.date, { runId });
    const emailStatus = await _sendDailyReports(request, result.documents, notify);
    const cleanup = _cleanupDownloadedFiles(result.documents);
    const finishedAt = new Date();
    const metrics = _buildRunMetrics(request.sources, result, emailStatus, {
      startedAt,
      finishedAt,
    });
    const failed = result.errors.length > 0;

    finalizeRun(runId, {
      totalDocuments: result.documents.length,
      totalMatches: result.matches.length,
      errorMessage: failed ? result.errors.join('\n') : undefined,
    });

    await _reportCompletion(request, {
      event: failed ? 'RUN_FAILED' : 'RUN_COMPLETED',
      runId,
      timestamp: finishedAt.toISOString(),
      date: request.date,
      metrics,
      summary: metrics.sources,
      cleanup,
      ...(failed ? { error: { code: 'SCRAPING_PARTIAL_FAILURE', message: result.errors.join('\n') } } : {}),
    });
    return { ...result, summary: metrics.sources, metrics, cleanup };
  } catch (err) {
    finalizeRun(runId, { errorMessage: err.message });
    await _reportCompletion(request, {
      event: 'RUN_FAILED',
      runId,
      timestamp: new Date().toISOString(),
      date: request.date,
      metrics: {
        startedAt: startedAt.toISOString(),
        finishedAt: new Date().toISOString(),
      },
      error: { code: err.code || 'RUN_FAILED', message: err.message },
    });
    throw err;
  }
}

function normalizeRequest({
  date = todayLima(),
  sources = ALL_SOURCES,
  delivery,
  webhookUrl,
  runId = null,
} = {}) {
  if (!isValidDate(date)) throw new Error('date debe usar formato YYYY-MM-DD');
  const normalizedSources = [...new Set((sources.length ? sources : ALL_SOURCES).map(source => source.toUpperCase()))];
  const invalidSource = normalizedSources.find(source => !ALL_SOURCES.includes(source));
  if (invalidSource) throw new Error(`Fuente no soportada: ${invalidSource}`);

  const candidateWebhookUrl = webhookUrl || delivery?.webhookUrl || process.env.WEBHOOK_URL || null;
  const normalizedWebhookUrl = candidateWebhookUrl && process.env.WEBHOOK_SECRET ? candidateWebhookUrl : null;
  if (normalizedWebhookUrl) validateWebhookUrl(normalizedWebhookUrl);

  return {
    date,
    sources: normalizedSources,
    webhookUrl: normalizedWebhookUrl,
    runId,
  };
}

async function _sendDailyReports(request, documents, notify) {
  const statuses = Object.fromEntries(request.sources.map(source => [source, {
    sent: false,
    provider: null,
    error: null,
  }]));
  if (!isMailConfigured()) {
    logger.info('Correo no configurado: se omite el envío de reportes.');
    return statuses;
  }

  for (const source of request.sources) {
    const report = buildDailyReport({
      date: request.date,
      source,
      documents: documents.filter(document => document.source === source),
    });
    if (_attachmentsSizeMb(report.attachments) > (Number(process.env.MAX_ATTACHMENT_MB) || 20)) {
      report.attachments = [];
      logger.warn(`Adjuntos omitidos por tamaño para ${source}; el correo conserva enlaces.`);
    }

    try {
      const delivery = await sendReport(report);
      statuses[source] = { sent: !delivery.skipped, provider: delivery.provider, error: null };
      await notify({ event: 'EMAIL_SENT', source, subject: report.subject });
    } catch (err) {
      logger.error(`No se pudo enviar el reporte ${source}: ${err.message}`);
      statuses[source] = { sent: false, provider: null, error: err.message };
      await notify({ event: 'EMAIL_FAILED', source, error: { code: 'EMAIL_FAILED', message: err.message } });
    }
  }

  return statuses;
}

async function _notify(request, event) {
  if (!request.webhookUrl) return;
  try {
    await sendWebhook(request.webhookUrl, event);
  } catch (err) {
    logger.error(err.message);
  }
}

/**
 * Reporta el evento de terminado (RUN_COMPLETED/RUN_FAILED) con toda la información
 * del run a la URL de webhook definida.
 */
async function _reportCompletion(request, event) {
  if (!request.webhookUrl) return;
  try {
    await sendWebhook(request.webhookUrl, event);
  } catch (err) {
    logger.error(`No se pudo reportar el webhook de terminado a ${request.webhookUrl}: ${err.message}`);
  }
}

function _buildRunMetrics(sources, result, emailStatus, { startedAt, finishedAt }) {
  const sourceMetrics = Object.fromEntries(sources.map(source => {
    const sourceDocuments = result.documents.filter(document => document.source === source);
    const sourceMatches = result.matches.filter(match => match.source === source);
    const reviewedCharacters = _reviewedCharacters(sourceDocuments);
    return [
      source,
      {
        documents: sourceDocuments.length,
        matches: sourceMatches.length,
        reviewedCharacters,
        estimatedReviewedWords: _estimatedWords(reviewedCharacters),
        matchedKeywords: _unique(sourceMatches.map(match => match.keyword)),
        emailSent: Boolean(emailStatus[source]?.sent),
        emailProvider: emailStatus[source]?.provider || null,
        emailError: emailStatus[source]?.error || null,
      },
    ];
  }));
  const totalReviewedCharacters = Object.values(sourceMetrics)
    .reduce((sum, source) => sum + source.reviewedCharacters, 0);

  return {
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    totalDocuments: result.documents.length,
    totalMatches: result.matches.length,
    totalReviewedCharacters,
    estimatedReviewedWords: _estimatedWords(totalReviewedCharacters),
    estimatedWordDivisor: 4,
    sources: sourceMetrics,
  };
}

function _publicDocument(documentId, runId, document) {
  const reviewedCharacters = _documentReviewedText(document).length;
  const baseUrl = (process.env.API_BASE_URL || '').replace(/\/$/, '');
  const publicDocument = {
    fileName: path.basename(document.localPath),
    sha256: document.sha256,
    source: document.source,
    title: document.title,
    detailUrl: document.detailUrl,
    pdfUrl: document.pdfUrl,
    matchedKeywords: document.rawMetadata?.sourceMatches || [],
    reviewedCharacters,
    estimatedReviewedWords: _estimatedWords(reviewedCharacters),
  };
  if (documentId) {
    publicDocument.id = documentId;
    publicDocument.url = `${baseUrl}/v1/runs/${runId}/documents/${documentId}/content`;
  }
  return publicDocument;
}

function _transientRun(runId, request, status) {
  return {
    id: runId,
    run_date: request.date,
    status,
    requested_sources: request.sources,
    delivery_mode: null,
    webhook_url: request.webhookUrl,
    mail_to: process.env.MAIL_TO || null,
    total_documents: 0,
    total_matches: 0,
    started_at: new Date().toISOString(),
    finished_at: null,
    error_message: null,
    persisted: isPersistenceEnabled(),
  };
}

function _attachmentsSizeMb(attachments) {
  return attachments.reduce((bytes, filePath) => bytes + fs.statSync(filePath).size, 0) / (1024 * 1024);
}

function _reviewedCharacters(documents) {
  const seen = new Set();
  return documents.reduce((sum, document) => {
    const key = document.detailUrl || document.pdfUrl || document.title;
    if (seen.has(key)) return sum;
    seen.add(key);
    return sum + _documentReviewedText(document).length;
  }, 0);
}

function _documentReviewedText(document) {
  return String(document.rawMetadata?.reviewedText || document.rawMetadata?.summary || document.title || '');
}

function _estimatedWords(characters) {
  return Math.round(characters / 4);
}

function _unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function _cleanupDownloadedFiles(documents) {
  const status = { deleted: 0, failed: 0 };
  const seen = new Set();

  for (const document of documents) {
    if (!document.localPath || seen.has(document.localPath)) continue;
    seen.add(document.localPath);

    try {
      if (fs.existsSync(document.localPath)) {
        fs.unlinkSync(document.localPath);
        status.deleted += 1;
      }
    } catch (err) {
      status.failed += 1;
      logger.error(`No se pudo eliminar PDF temporal ${document.localPath}: ${err.message}`);
    }
  }

  if (status.deleted || status.failed) {
    logger.info(`Limpieza de PDFs temporales: ${status.deleted} eliminado(s), ${status.failed} fallido(s).`);
  }

  return status;
}

module.exports = {
  ALL_SOURCES,
  _buildRunMetrics,
  _cleanupDownloadedFiles,
  _documentReviewedText,
  _estimatedWords,
  normalizeRequest,
  runLegalResearch,
  submitLegalResearch,
};
