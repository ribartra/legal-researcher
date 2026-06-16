'use strict';

const { getDb, isPersistenceEnabled } = require('./db');
const { randomUUID } = require('crypto');

function createRun(date, {
  id = randomUUID(),
  status = 'running',
  sources = [],
  webhookUrl = null,
  mailTo = null,
} = {}) {
  if (!isPersistenceEnabled()) return id;

  const db = getDb();
  db.prepare(`
    INSERT INTO runs
      (id, run_date, started_at, status, requested_sources, delivery_mode, webhook_url, mail_to)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, date, new Date().toISOString(), status, _serializeSources(sources),
    null, webhookUrl, mailTo,
  );
  return id;
}

function updateRunStatus(id, status) {
  if (!isPersistenceEnabled()) return;
  getDb().prepare('UPDATE runs SET status = ? WHERE id = ?').run(status, id);
}

function finalizeRun(id, { totalDocuments, totalMatches, errorMessage } = {}) {
  if (!isPersistenceEnabled()) return;
  const db = getDb();
  db.prepare(`
    UPDATE runs
    SET finished_at = ?, status = ?, total_documents = ?, total_matches = ?, error_message = ?
    WHERE id = ?
  `).run(
    new Date().toISOString(),
    errorMessage ? 'error' : 'ok',
    totalDocuments ?? 0,
    totalMatches ?? 0,
    errorMessage ?? null,
    id,
  );
}

function insertDocument(runId, doc) {
  if (!isPersistenceEnabled()) return null;

  const db = getDb();
  const id = randomUUID();
  db.prepare(`
    INSERT OR IGNORE INTO documents
      (id, run_id, source, publication_date, entity, section, title, detail_url, pdf_url, local_path, sha256, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, runId, doc.source, doc.publicationDate, doc.entity ?? null,
    doc.section ?? null, doc.title, doc.detailUrl ?? null,
    doc.pdfUrl ?? null, doc.localPath ?? null, doc.sha256 ?? null,
    doc.status ?? 'processed', new Date().toISOString(),
  );
  return id;
}

function insertMatch(documentId, match) {
  if (!isPersistenceEnabled() || !documentId) return;

  const db = getDb();
  const id = randomUUID();
  db.prepare(`
    INSERT INTO matches (id, document_id, keyword, category, page_number, snippet, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, documentId, match.keyword, match.category ?? null,
    match.pageNumber ?? null, match.snippet ?? null,
    new Date().toISOString(),
  );
}

function findActiveDuplicateRun(date, sources) {
  if (!isPersistenceEnabled()) return null;

  return getDb().prepare(`
    SELECT * FROM runs
    WHERE run_date = ? AND requested_sources = ? AND status IN ('queued', 'running')
    ORDER BY started_at DESC
    LIMIT 1
  `).get(date, _serializeSources(sources));
}

function getRun(id) {
  if (!isPersistenceEnabled()) return null;
  return _parseRun(getDb().prepare('SELECT * FROM runs WHERE id = ?').get(id));
}

function listDocumentsByRun(runId) {
  if (!isPersistenceEnabled()) return [];

  return getDb().prepare(`
    SELECT id, run_id, source, publication_date, entity, section, title, detail_url, pdf_url, sha256, status, created_at
    FROM documents
    WHERE run_id = ?
    ORDER BY source, created_at
  `).all(runId);
}

function getDocumentById(id) {
  if (!isPersistenceEnabled()) return null;
  return getDb().prepare('SELECT * FROM documents WHERE id = ?').get(id);
}

function _serializeSources(sources) {
  return JSON.stringify([...sources].sort());
}

function _parseRun(run) {
  if (!run) return null;
  return {
    ...run,
    requested_sources: JSON.parse(run.requested_sources || '[]'),
  };
}

module.exports = {
  createRun,
  finalizeRun,
  findActiveDuplicateRun,
  getDocumentById,
  getRun,
  insertDocument,
  insertMatch,
  isPersistenceEnabled,
  listDocumentsByRun,
  updateRunStatus,
};
