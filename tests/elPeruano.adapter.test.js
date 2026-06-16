'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ElPeruanoAdapter } = require('../src/sources/elPeruano.adapter');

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

  assert.equal(documents.length, 1);
  assert.equal(documents[0].pdfUrl, 'https://example.test/individual.pdf');
  assert.deepEqual(documents[0].rawMetadata.sourceMatches, ['protección al consumidor']);
});
