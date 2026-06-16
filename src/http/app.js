'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const { submitLegalResearch } = require('../services/legalResearch.service');
const {
  getDocumentById,
  getRun,
  isPersistenceEnabled,
  listDocumentsByRun,
} = require('../storage/repository');

function createApp({ apiToken = process.env.API_TOKEN } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.use('/v1', bearerAuth(apiToken));

  app.post('/v1/runs', (req, res) => {
    try {
      const run = submitLegalResearch({
        date: req.body.date,
        sources: req.body.sources,
        mailTo: req.body.mailTo,
        delivery: req.body.delivery,
      });
      res.status(202).json(_publicRun(run));
    } catch (err) {
      if (err.code === 'RUN_ALREADY_ACTIVE') {
        res.status(409).json({ error: err.code, run: _publicRun(err.run) });
        return;
      }
      res.status(400).json({ error: 'INVALID_REQUEST', message: err.message });
    }
  });

  app.get('/v1/runs/:runId', (req, res) => {
    if (!isPersistenceEnabled()) {
      res.status(503).json({ error: 'PERSISTENCE_DISABLED' });
      return;
    }

    const run = getRun(req.params.runId);
    if (!run) {
      res.status(404).json({ error: 'RUN_NOT_FOUND' });
      return;
    }
    res.json(_publicRun(run));
  });

  app.get('/v1/runs/:runId/documents', (req, res) => {
    if (!isPersistenceEnabled()) {
      res.status(503).json({ error: 'PERSISTENCE_DISABLED' });
      return;
    }

    const run = getRun(req.params.runId);
    if (!run) {
      res.status(404).json({ error: 'RUN_NOT_FOUND' });
      return;
    }
    res.json(listDocumentsByRun(run.id).map(document => _publicDocument(req, document)));
  });

  app.get('/v1/runs/:runId/documents/:documentId/content', (req, res) => {
    if (!isPersistenceEnabled()) {
      res.status(503).json({ error: 'PERSISTENCE_DISABLED' });
      return;
    }

    const document = getDocumentById(req.params.documentId);
    if (!document || document.run_id !== req.params.runId) {
      res.status(404).json({ error: 'DOCUMENT_NOT_FOUND' });
      return;
    }
    if (!document.local_path || !fs.existsSync(document.local_path)) {
      res.status(404).json({ error: 'DOCUMENT_FILE_NOT_FOUND' });
      return;
    }
    res.download(path.resolve(document.local_path), path.basename(document.local_path));
  });

  return app;
}

function bearerAuth(apiToken) {
  return (req, res, next) => {
    if (!apiToken) {
      res.status(503).json({ error: 'API_TOKEN_NOT_CONFIGURED' });
      return;
    }
    if (req.get('authorization') !== `Bearer ${apiToken}`) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    next();
  };
}

function _publicRun(run) {
  return {
    runId: run.id,
    date: run.run_date,
    status: run.status,
    sources: run.requested_sources,
    totalDocuments: run.total_documents,
    totalMatches: run.total_matches,
    startedAt: run.started_at,
    finishedAt: run.finished_at,
    error: run.error_message,
    persisted: run.persisted ?? true,
  };
}

function _publicDocument(req, document) {
  return {
    id: document.id,
    source: document.source,
    publicationDate: document.publication_date,
    title: document.title,
    detailUrl: document.detail_url,
    pdfUrl: document.pdf_url,
    sha256: document.sha256,
    status: document.status,
    downloadUrl: `${req.protocol}://${req.get('host')}/v1/runs/${document.run_id}/documents/${document.id}/content`,
  };
}

module.exports = { bearerAuth, createApp };
