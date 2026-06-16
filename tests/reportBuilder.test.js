'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildDailyReport } = require('../src/report/reportBuilder');

test('OSIPTEL report groups every PDF from the matching item', () => {
  const documents = [
    _osiptelDocument('Resolución', '/tmp/resolution.pdf'),
    _osiptelDocument('Informe', '/tmp/report.pdf'),
  ];

  const report = buildDailyReport({ date: '2026-06-01', source: 'OSIPTEL', documents });

  assert.equal(report.subject, '[Buscador diario de normas] 01/06/2026 - OSIPTEL');
  assert.deepEqual(report.attachments, ['/tmp/resolution.pdf', '/tmp/report.pdf']);
  assert.match(report.html, /proyecto de norma/);
  assert.match(report.html, />Resolución</);
  assert.match(report.html, />Informe</);
});

function _osiptelDocument(attachmentLabel, localPath) {
  return {
    source: 'OSIPTEL',
    title: `Resolución N.° 1 - ${attachmentLabel}`,
    detailUrl: 'https://example.test/item',
    pdfUrl: `https://example.test/${attachmentLabel}.pdf`,
    localPath,
    rawMetadata: {
      attachmentLabel,
      sourceMatches: ['proyecto de norma'],
    },
  };
}
