'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ElPeruanoAdapter, _individualPdfUrl } = require('../src/sources/elPeruano.adapter');

test('El Peruano selects only individual downloads with a matching subtitle', () => {
  const adapter = new ElPeruanoAdapter();
  const html = `
    <article>
      <h4>Entidad</h4>
      <h5><a href="/dispositivo/NL/1-1">RESOLUCIÓN N° 1</a></h5>
      <p>Norma sobre protección al consumidor.</p>
      <input value="Descarga individual" data-url="https://example.test/individual.pdf">
      <span>Fecha: 01/06/2026</span>
    </article>
    <article>
      <h4>Entidad</h4>
      <h5><a href="/dispositivo/NL/2-1">RESOLUCIÓN N° 2</a></h5>
      <p>Norma sin términos relevantes.</p>
      <input value="Descarga individual" data-url="https://example.test/unrelated.pdf">
      <span>Fecha: 01/06/2026</span>
    </article>
    <article>
      <h4>Entidad</h4>
      <h5><a href="/dispositivo/NL/3-1">RESOLUCIÓN N° 3</a></h5>
      <p>Norma sobre telecomunicaciones.</p>
      <input value="Todo el cuadernillo" data-url="https://example.test/booklet.pdf">
      <span>Fecha: 01/06/2026</span>
    </article>
  `;

  const documents = adapter._extractListDocuments(html, 'https://example.test/Normas', '2026-06-01');

  assert.equal(documents.length, 2);
  assert.equal(documents[0].pdfUrl, 'https://example.test/individual.pdf');
  assert.deepEqual(documents[0].rawMetadata.sourceMatches, ['protección al consumidor']);
  assert.equal(documents[1].pdfUrl, null);
  assert.equal(documents[1].detailUrl, 'https://example.test/dispositivo/NL/3-1');
});

test('extracts individual PDF URLs from current detail pages', () => {
  const html = '"urlPDF",\\"/api/archivo/file/abc/*/123-1.PDF\\",';
  assert.equal(_individualPdfUrl(html, 'https://busquedas.elperuano.pe/dispositivo/NL/123-1'),
    'https://busquedas.elperuano.pe/api/archivo/file/abc/*/123-1.PDF');
  assert.equal(_individualPdfUrl('no pdf', 'https://example.test/'), null);
});

test('El Peruano matches complete keywords only', () => {
  const { findTextKeywords } = require('../src/matching/textMatcher');
  const terms = ['chip', 'telefonía móvil'];
  assert.deepEqual(findTextKeywords('Huachipa y Chinchipe', terms, { wholeWords: true }), []);
  assert.deepEqual(findTextKeywords('CHIP y Telefonia Movil', terms, { wholeWords: true }), terms);
});
