'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createRun,
  getRun,
  insertDocument,
  isPersistenceEnabled,
} = require('../src/storage/repository');

test('storage is optional when persistence is disabled', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;

  delete process.env.DATABASE_URL;

  try {
    assert.equal(isPersistenceEnabled(), false);
    const runId = createRun('2026-06-16', { sources: ['OSIPTEL'] });
    assert.equal(typeof runId, 'string');
    assert.equal(getRun(runId), null);
    assert.equal(insertDocument(runId, {
      source: 'OSIPTEL',
      publicationDate: '2026-06-16',
      title: 'Documento de prueba',
    }), null);
  } finally {
    if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDatabaseUrl;
  }
});
