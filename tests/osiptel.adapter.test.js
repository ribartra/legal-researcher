'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { OsiptelAdapter } = require('../src/sources/osiptel.adapter');

test('OSIPTEL downloads every PDF in an item when its subtitle matches', () => {
  const adapter = new OsiptelAdapter();
  const documents = adapter._buildDocuments({
    detailUrl: 'https://example.test/item',
    downloads: [
      { url: 'https://example.test/resolution.pdf', label: 'Resolución' },
      { url: 'https://example.test/report.pdf', label: 'Informe' },
    ],
    publicationDate: '2026-06-01',
    sourceMatches: ['proyecto de norma'],
    summary: 'Proyecto de norma',
    title: 'Resolución N.° 1',
  });

  assert.deepEqual(documents.map(document => document.pdfUrl), [
    'https://example.test/resolution.pdf',
    'https://example.test/report.pdf',
  ]);
});

test('OSIPTEL skips every PDF in an item when its subtitle does not match', () => {
  const adapter = new OsiptelAdapter();
  const documents = adapter._buildDocuments({
    detailUrl: 'https://example.test/item',
    downloads: [{ url: 'https://example.test/resolution.pdf', label: 'Resolución' }],
    publicationDate: '2026-06-01',
    sourceMatches: [],
    summary: 'Licencia sin goce de haber',
    title: 'Resolución N.° 2',
  });

  assert.deepEqual(documents, []);
});
