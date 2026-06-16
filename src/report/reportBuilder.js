'use strict';

/**
 * Construye el correo diario de una fuente.
 * @param {object} params
 * @param {string} params.date
 * @param {'EL_PERUANO' | 'OSIPTEL'} params.source
 * @param {object[]} params.documents
 * @returns {{ subject: string, html: string, attachments: string[] }}
 */
function buildDailyReport({ date, source, documents }) {
  const subject = `[Buscador diario de normas] ${_formatDate(date)} - ${source}`;
  const attachments = documents.map(document => document.localPath).filter(Boolean);
  const body = documents.length === 0
    ? '<p>No se encontraron coincidencias para la fecha.</p>'
    : source === 'OSIPTEL'
      ? _buildOsiptelBody(documents)
      : _buildElPeruanoBody(documents);

  return {
    subject,
    html: `<h1>${_escape(subject)}</h1>${body}`,
    attachments,
  };
}

function _buildElPeruanoBody(documents) {
  return `<ul>${documents.map(document => `
    <li>
      <strong>${_escape(document.title)}</strong><br>
      Coincidencias: ${_escape(_matches(document).join(', '))}<br>
      PDF: ${_link(document)}
    </li>`).join('')}</ul>`;
}

function _buildOsiptelBody(documents) {
  const groups = new Map();
  for (const document of documents) {
    const key = document.detailUrl || document.title;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(document);
  }

  return [...groups.values()].map(group => `
    <section>
      <h2>${_escape(_groupTitle(group[0].title))}</h2>
      <p>Coincidencias: ${_escape(_matches(group[0]).join(', '))}</p>
      <ul>${group.map(document => `<li>${_link(document)}</li>`).join('')}</ul>
    </section>`).join('');
}

function _matches(document) {
  return document.rawMetadata?.sourceMatches || [];
}

function _groupTitle(title) {
  return title.split(' - ')[0];
}

function _link(document) {
  const label = document.rawMetadata?.attachmentLabel || document.title;
  return `<a href="${_escape(document.pdfUrl || '')}">${_escape(label)}</a>`;
}

function _formatDate(date) {
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
}

function _escape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

module.exports = { buildDailyReport };
