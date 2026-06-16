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
    mailTo: request.mailTo,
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
  const runId = request.runId || createRun(request.date, {
    status: 'queued',
    sources: request.sources,
    webhookUrl: request.webhookUrl,
    mailTo: request.mailTo,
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
    const summary = _buildSummary(request.sources, result, emailStatus);
    const failed = result.errors.length > 0;

    finalizeRun(runId, {
      totalDocuments: result.documents.length,
      totalMatches: result.matches.length,
      errorMessage: failed ? result.errors.join('\n') : undefined,
    });

    await _reportCompletion(request, {
      event: failed ? 'RUN_FAILED' : 'RUN_COMPLETED',
      runId,
      timestamp: new Date().toISOString(),
      date: request.date,
      summary,
      cleanup,
      ...(failed ? { error: { code: 'SCRAPING_PARTIAL_FAILURE', message: result.errors.join('\n') } } : {}),
    });
    return { ...result, summary, cleanup };
  } catch (err) {
    finalizeRun(runId, { errorMessage: err.message });
    await _reportCompletion(request, {
      event: 'RUN_FAILED',
      runId,
      timestamp: new Date().toISOString(),
      date: request.date,
      error: { code: err.code || 'RUN_FAILED', message: err.message },
    });
    throw err;
  }
}

function normalizeRequest({
  date = todayLima(),
  sources = ALL_SOURCES,
  mailTo = process.env.MAIL_TO || null,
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
    mailTo,
    webhookUrl: normalizedWebhookUrl,
    runId,
  };
}

async function _sendDailyReports(request, documents, notify) {
  const statuses = Object.fromEntries(request.sources.map(source => [source, false]));
  if (!isMailConfigured(request.mailTo)) {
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
      await sendReport({ ...report, to: request.mailTo });
      statuses[source] = true;
      await notify({ event: 'EMAIL_SENT', source, subject: report.subject });
    } catch (err) {
      logger.error(`No se pudo enviar el reporte ${source}: ${err.message}`);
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

function _buildSummary(sources, result, emailStatus) {
  return Object.fromEntries(sources.map(source => [
    source,
    {
      matches: result.matches.filter(match => match.source === source).length,
      documents: result.documents.filter(document => document.source === source).length,
      emailSent: emailStatus[source],
    },
  ]));
}

function _publicDocument(documentId, runId, document) {
  const baseUrl = (process.env.API_BASE_URL || '').replace(/\/$/, '');
  const publicDocument = {
    fileName: path.basename(document.localPath),
    sha256: document.sha256,
    source: document.source,
    title: document.title,
    detailUrl: document.detailUrl,
    pdfUrl: document.pdfUrl,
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
    mail_to: request.mailTo,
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

module.exports = { ALL_SOURCES, _cleanupDownloadedFiles, normalizeRequest, runLegalResearch, submitLegalResearch };
