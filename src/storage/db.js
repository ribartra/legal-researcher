'use strict';

const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

let _db = null;

function isPersistenceEnabled() {
  return Boolean(process.env.DATABASE_URL);
}

function getDb() {
  if (_db) return _db;
  if (!isPersistenceEnabled()) {
    throw new Error('Persistencia SQLite desactivada: DATABASE_URL no configurado');
  }

  const dbPath = process.env.DATABASE_URL;
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  _db = new Database(dbPath);
  _db.pragma('journal_mode = WAL');

  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  _db.exec(schema);
  _migrate(_db);

  return _db;
}

function _migrate(db) {
  _ensureRunColumn(db, 'requested_sources', 'TEXT');
  _ensureRunColumn(db, 'delivery_mode', 'TEXT');
  _ensureRunColumn(db, 'webhook_url', 'TEXT');
  _ensureRunColumn(db, 'mail_to', 'TEXT');

  const documentsSql = db.prepare(`
    SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'documents'
  `).pluck().get();
  if (documentsSql && !/UNIQUE\s*\(\s*run_id\s*,/i.test(documentsSql)) {
    db.transaction(() => {
      db.exec(`
        ALTER TABLE documents RENAME TO documents_legacy;
        CREATE TABLE documents (
          id TEXT PRIMARY KEY,
          run_id TEXT NOT NULL,
          source TEXT NOT NULL,
          publication_date TEXT NOT NULL,
          entity TEXT,
          section TEXT,
          title TEXT NOT NULL,
          detail_url TEXT,
          pdf_url TEXT,
          local_path TEXT,
          sha256 TEXT,
          status TEXT NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE(run_id, source, publication_date, title, sha256)
        );
        INSERT INTO documents
          (id, run_id, source, publication_date, entity, section, title, detail_url, pdf_url, local_path, sha256, status, created_at)
        SELECT
          id, run_id, source, publication_date, entity, section, title, detail_url, pdf_url, local_path, sha256, status, created_at
        FROM documents_legacy;
        DROP TABLE documents_legacy;
      `);
    })();
  }
}

function _ensureRunColumn(db, name, type) {
  const columns = db.prepare('PRAGMA table_info(runs)').all();
  if (!columns.some(column => column.name === name)) {
    db.exec(`ALTER TABLE runs ADD COLUMN ${name} ${type}`);
  }
}

module.exports = { getDb, isPersistenceEnabled };
