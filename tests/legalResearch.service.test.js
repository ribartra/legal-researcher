'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  _buildRunMetrics,
  _cleanupDownloadedFiles,
  _estimatedWords,
  normalizeRequest,
} = require('../src/services/legalResearch.service');

test('normalizeRequest validates sources and HTTPS webhook URLs', () => {
  const originalSecret = process.env.WEBHOOK_SECRET;
  process.env.WEBHOOK_SECRET = 'secret';

  try {
    const request = normalizeRequest({
      date: '2026-06-01',
      sources: ['osiptel'],
      delivery: {
        webhookUrl: 'https://cliente.example/webhooks/legal-researcher',
      },
    });

    assert.deepEqual(request.sources, ['OSIPTEL']);
    assert.equal(request.webhookUrl, 'https://cliente.example/webhooks/legal-researcher');
    assert.throws(
      () => normalizeRequest({
        date: '2026-06-01',
        delivery: { webhookUrl: 'http://cliente.example/webhook' },
      }),
      /HTTPS/,
    );
  } finally {
    if (originalSecret === undefined) delete process.env.WEBHOOK_SECRET;
    else process.env.WEBHOOK_SECRET = originalSecret;
  }
});

test('normalizeRequest omits webhook when secret is absent', () => {
  const originalSecret = process.env.WEBHOOK_SECRET;
  delete process.env.WEBHOOK_SECRET;

  try {
    const request = normalizeRequest({
      date: '2026-06-01',
      delivery: { webhookUrl: 'https://cliente.example/webhooks/legal-researcher' },
    });

    assert.equal(request.webhookUrl, null);
  } finally {
    if (originalSecret === undefined) delete process.env.WEBHOOK_SECRET;
    else process.env.WEBHOOK_SECRET = originalSecret;
  }
});

test('normalizeRequest ignores mail recipients from API payload', () => {
  const request = normalizeRequest({
    date: '2026-06-01',
    mailTo: 'payload@example.test',
  });

  assert.equal(Object.hasOwn(request, 'mailTo'), false);
});

test('cleanupDownloadedFiles removes downloaded PDFs once', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'legal-cleanup-test-'));
  const pdfPath = path.join(tempRoot, 'document.pdf');
  fs.writeFileSync(pdfPath, 'pdf');

  const status = _cleanupDownloadedFiles([
    { localPath: pdfPath },
    { localPath: pdfPath },
    { localPath: path.join(tempRoot, 'missing.pdf') },
  ]);

  assert.deepEqual(status, { deleted: 1, failed: 0 });
  assert.equal(fs.existsSync(pdfPath), false);
});

test('buildRunMetrics includes KPI fields for n8n', () => {
  const startedAt = new Date('2026-06-17T10:00:00.000Z');
  const finishedAt = new Date('2026-06-17T10:00:02.500Z');
  const result = {
    documents: [
      {
        source: 'EL_PERUANO',
        title: 'Norma 1',
        detailUrl: 'https://example.test/1',
        rawMetadata: {
          reviewedText: 'telecomunicaciones y proteccion al consumidor',
          sourceMatches: ['telecomunicaciones'],
        },
      },
      {
        source: 'EL_PERUANO',
        title: 'Norma 2',
        detailUrl: 'https://example.test/2',
        rawMetadata: {
          reviewedText: 'chip',
          sourceMatches: ['chip'],
        },
      },
    ],
    matches: [
      { source: 'EL_PERUANO', keyword: 'telecomunicaciones' },
      { source: 'EL_PERUANO', keyword: 'chip' },
    ],
  };

  const metrics = _buildRunMetrics(['EL_PERUANO', 'OSIPTEL'], result, {
    EL_PERUANO: { sent: true, provider: 'aldeamo', error: null },
    OSIPTEL: { sent: false, provider: null, error: null },
  }, { startedAt, finishedAt });

  assert.equal(metrics.durationMs, 2500);
  assert.equal(metrics.totalDocuments, 2);
  assert.equal(metrics.totalMatches, 2);
  assert.equal(metrics.totalReviewedCharacters, 49);
  assert.equal(metrics.estimatedReviewedWords, 12);
  assert.deepEqual(metrics.sources.EL_PERUANO.matchedKeywords, ['telecomunicaciones', 'chip']);
  assert.equal(metrics.sources.EL_PERUANO.emailProvider, 'aldeamo');
  assert.equal(metrics.sources.OSIPTEL.reviewedCharacters, 0);
});

test('estimatedWords uses characters divided by four', () => {
  assert.equal(_estimatedWords(0), 0);
  assert.equal(_estimatedWords(10), 3);
});
