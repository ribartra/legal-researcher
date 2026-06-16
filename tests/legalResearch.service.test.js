'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _cleanupDownloadedFiles, normalizeRequest } = require('../src/services/legalResearch.service');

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
