'use strict';

const { SourceAdapter } = require('./SourceAdapter');
const { SOURCE_KEYWORDS } = require('../config/sourceKeywords');
const { findTextKeywords } = require('../matching/textMatcher');
const { fetchText } = require('../utils/http');
const { absolutizeUrl, stripTags, decodeHtml } = require('../utils/html');

const MONTHS = {
  enero: '01',
  febrero: '02',
  marzo: '03',
  abril: '04',
  mayo: '05',
  junio: '06',
  julio: '07',
  agosto: '08',
  setiembre: '09',
  septiembre: '09',
  octubre: '10',
  noviembre: '11',
  diciembre: '12',
};

class OsiptelAdapter extends SourceAdapter {
  constructor({ baseUrl = process.env.SOURCE_OSIPTEL_URL } = {}) {
    super();
    this.baseUrl = baseUrl || 'https://www.gob.pe/institucion/osiptel/normas-legales';
    this.maxPages = Number(process.env.OSIPTEL_MAX_PAGES) || 5;
  }

  get name() { return 'OSIPTEL'; }

  /**
   * @param {string} _date - YYYY-MM-DD
   * @returns {Promise<object[]>}
   */
  async collectDailyDocuments(date) {
    const documents = [];
    const seen = new Set();

    for (let page = 1; ; page += 1) {
      const listUrl = this._pageUrl(page, date);
      const { text: html } = await fetchText(listUrl);
      const detailUrls = this._extractDetailUrls(html);
      const count = html.match(/class=["'][^"']*js-rules-search-results-count[^"']*["'][^>]*>\s*([\d.,]+)\s+resultados?/i);
      if (!count || !html.includes('js-rules-search-results') || (Number(count[1].replace(/[.,]/g, '')) > 0 && !detailUrls.length)) {
        throw new Error('Estructura inesperada del listado OSIPTEL');
      }

      for (const detailUrl of detailUrls) {
        if (seen.has(detailUrl)) continue;
        seen.add(detailUrl);

        const detail = await this._collectDetail(detailUrl);
        if (!detail.publicationDate) continue;
        if (detail.publicationDate !== date) continue;

        documents.push(...detail.documents);
      }

      const next = [...html.matchAll(/<a\b[^>]*rel=["']next["'][^>]*href=["']([^"']+)["']/gi)]
        .map(match => absolutizeUrl(match[1], this.baseUrl))
        .some(url => url && Number(new URL(url).searchParams.get('sheet')) === page + 1);
      if (!next) break;
      if (page >= this.maxPages) throw new Error(`OSIPTEL excedió el límite de ${this.maxPages} páginas`);
    }

    return documents;
  }

  _pageUrl(page, date) {
    const url = new URL(this.baseUrl);
    url.searchParams.set('filter[start_date]', date);
    url.searchParams.set('filter[end_date]', date);
    if (page > 1) url.searchParams.set('sheet', String(page));
    return url.toString();
  }

  _extractDetailUrls(html) {
    const urls = new Set();
    const regex = /aria-labelledby=["']p-filter-item-[^"']*["'][^>]*href=["']([^"']*\/institucion\/osiptel\/normas-legales\/\d+[^"']*)["']/gi;
    let match;
    while ((match = regex.exec(html)) !== null) {
      urls.add(absolutizeUrl(match[1], this.baseUrl));
    }
    return [...urls].filter(Boolean);
  }

  async _collectDetail(detailUrl) {
    const { text: html } = await fetchText(detailUrl);
    const header = html.match(/<div[^>]*class=["'][^"']*institution-document__header[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)?.[1];
    if (!header) throw new Error(`Estructura inesperada del detalle OSIPTEL: ${detailUrl}`);
    const title = _firstText(header, /<h2[^>]*>([\s\S]*?)<\/h2>/i);
    const summary = _metaContent(html, 'description') || _descriptionBlock(html) || title;
    const publicationDate = _parseSpanishDate(stripTags(header).match(/(\d{1,2}\s+de\s+\w+\s+de\s+\d{4})/i)?.[1]);
    if (!title || !publicationDate) throw new Error(`Título o fecha ausente en detalle OSIPTEL: ${detailUrl}`);
    const downloads = _extractDownloadLinks(html, detailUrl);
    const sourceMatches = findTextKeywords(summary, SOURCE_KEYWORDS.OSIPTEL);
    if (sourceMatches.length && !downloads.length) throw new Error(`No se encontraron PDF para ${detailUrl}`);

    return {
      publicationDate,
      documents: this._buildDocuments({
        detailUrl,
        downloads,
        publicationDate,
        sourceMatches,
        summary,
        title,
      }),
    };
  }

  _buildDocuments({ detailUrl, downloads, publicationDate, sourceMatches, summary, title }) {
    return sourceMatches.length === 0 ? [] : downloads.map((download, idx) => ({
        source: this.name,
        publicationDate,
        entity: 'OSIPTEL',
        section: 'Normas y documentos legales',
        title: downloads.length === 1 ? `${title} - ${summary}` : `${title} - ${download.label || `Documento ${idx + 1}`}`,
        detailUrl,
        pdfUrl: download.url,
        rawMetadata: { summary, attachmentLabel: download.label, sourceMatches, reviewedText: summary || title },
      }));
  }
}

function _firstText(html, regex) {
  const match = html.match(regex);
  return match ? stripTags(match[1]) : null;
}

function _paragraphAfterTitle(html) {
  const main = html.split(/<h1[^>]*>[\s\S]*?<\/h1>/i)[1] || html;
  const match = main.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
  return match ? stripTags(match[1]) : null;
}

function _extractDownloadLinks(html, baseUrl) {
  const links = [];
  const cardRegex = /<div[^>]+class=["'][^"']*shadow-campaign-card[\s\S]*?href=["']([^"']+\.pdf[^"']*)["'][\s\S]*?<h3[^>]*>([\s\S]*?)<\/h3>/gi;
  let cardMatch;
  while ((cardMatch = cardRegex.exec(html)) !== null) {
    const url = absolutizeUrl(cardMatch[1], baseUrl);
    if (url) links.push({ url, label: stripTags(cardMatch[2]) || 'PDF' });
  }
  if (links.length > 0) return _uniqueByUrl(links);

  const regex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    const url = absolutizeUrl(match[1], baseUrl);
    const label = stripTags(match[2]);
    if (!url || !/cdn\.www\.gob\.pe|\.pdf(?:$|\?)/i.test(url)) continue;
    if (!/descargar|pdf/i.test(decodeHtml(match[2])) && !/\.pdf(?:$|\?)/i.test(url)) continue;
    links.push({ url, label: label || 'PDF' });
  }
  return _uniqueByUrl(links);
}

function _metaContent(html, name) {
  const regex = new RegExp(`<meta[^>]+name=["']${name}["'][^>]+content=["']([^"']+)["']`, 'i');
  const match = html.match(regex);
  return match ? decodeHtml(match[1]).replace(/\s+#gobpe$/i, '').trim() : null;
}

function _descriptionBlock(html) {
  const match = html.match(/<div[^>]+class=["'][^"']*description[^"']*[\s\S]*?<div>([\s\S]*?)<\/div>/i);
  return match ? stripTags(match[1]) : null;
}

function _uniqueByUrl(links) {
  const seen = new Set();
  return links.filter(link => {
    if (seen.has(link.url)) return false;
    seen.add(link.url);
    return true;
  });
}

function _parseSpanishDate(value) {
  if (!value) return null;
  const match = value.toLowerCase().match(/(\d{1,2})\s+de\s+(\w+)\s+de\s+(\d{4})/);
  if (!match) return null;
  const [, day, monthName, year] = match;
  const month = MONTHS[monthName];
  if (!month) return null;
  return `${year}-${month}-${day.padStart(2, '0')}`;
}

module.exports = { OsiptelAdapter };
