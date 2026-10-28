'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { OsiptelAdapter } = require('../src/sources/osiptel.adapter');
const http = require('node:http');

test('OSIPTEL filters by date, follows sheet pagination and excludes featured links', async t => {
  const requests = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    requests.push(url);
    if (url.pathname.includes('/normas-legales/')) {
      res.end('<div class="institution-document__header"><h2>Resolucion</h2><p>30 de junio de 2026</p></div><div class="description"><div>proyecto de norma</div></div><a href="https://cdn.www.gob.pe/a.pdf">Descargar PDF</a>');
      return;
    }
    const second = url.searchParams.get('sheet') === '2';
    res.end(`<div class="rules-index"><p class="js-rules-search-results-count">2 resultados:</p><ul class="js-rules-search-results"><a aria-labelledby="p-filter-item-${second ? 2 : 1}" href="/institucion/osiptel/normas-legales/${second ? 2 : 1}-test">Norma</a></ul><a href="/institucion/osiptel/normas-legales/99-featured">Destacado</a>${second ? '' : '<a rel="next" href="?sheet=2">2</a>'}</div>`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const adapter = new OsiptelAdapter({ baseUrl: `http://127.0.0.1:${server.address().port}/institucion/osiptel/normas-legales` });
  const docs = await adapter.collectDailyDocuments('2026-06-30');
  assert.equal(docs.length, 2);
  assert.equal(requests.filter(u => u.pathname.endsWith('99-featured')).length, 0);
  const lists = requests.filter(u => u.pathname.endsWith('/normas-legales'));
  assert.equal(lists.length, 2);
  assert.ok(lists.every(u => u.searchParams.get('filter[start_date]') === '2026-06-30' && u.searchParams.get('filter[end_date]') === '2026-06-30'));
  assert.equal(lists[1].searchParams.get('sheet'), '2');
});

test('OSIPTEL rejects malformed listings', async t => {
  const server = http.createServer((req, res) => res.end('<div class="rules-index">changed</div>'));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const adapter = new OsiptelAdapter({ baseUrl: `http://127.0.0.1:${server.address().port}/institucion/osiptel/normas-legales` });
  await assert.rejects(adapter.collectDailyDocuments('2026-06-30'), /Estructura inesperada/);
});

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
