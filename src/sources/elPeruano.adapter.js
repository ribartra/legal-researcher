'use strict';

const { SourceAdapter } = require('./SourceAdapter');
const { SOURCE_KEYWORDS } = require('../config/sourceKeywords');
const { findTextKeywords } = require('../matching/textMatcher');
const { fetchText } = require('../utils/http');
const { absolutizeUrl, decodeHtml, stripTags } = require('../utils/html');

class ElPeruanoAdapter extends SourceAdapter {
  constructor({ baseUrl = process.env.SOURCE_EL_PERUANO_URL } = {}) {
    super();
    this.baseUrl = baseUrl || 'https://busquedas.elperuano.pe/';
    this.maxDetails = Number(process.env.EL_PERUANO_MAX_DETAILS) || 40;
  }

  get name() { return 'EL_PERUANO'; }

  /**
   * @param {string} _date - YYYY-MM-DD
   * @returns {Promise<object[]>}
   */
  async collectDailyDocuments(date) {
    const configuredUrls = this.baseUrl
      .split(',')
      .map(url => url.trim())
      .filter(Boolean);

    const documentsFromLists = [];
    const explicitlyConfiguredDetailUrls = new Set();
    for (const url of configuredUrls) {
      if (/\/dispositivo\/(?:NL|BO)\//i.test(url)) {
        explicitlyConfiguredDetailUrls.add(url);
        continue;
      }

      const html = /\/Normas\/?$/i.test(new URL(url).pathname)
        ? await this._fetchDailyList(url, date)
        : (await fetchText(url)).text;

      const listedDocuments = this._extractListDocuments(html, url, date);
      for (const document of listedDocuments) {
        if (!document.pdfUrl) {
          const { text: detailHtml } = await fetchText(document.detailUrl);
          document.pdfUrl = _individualPdfUrl(detailHtml, document.detailUrl);
          if (!document.pdfUrl) throw new Error(`No se encontró el PDF individual de ${document.detailUrl}`);
        }
        documentsFromLists.push(document);
      }
    }

    const documents = [...documentsFromLists];
    for (const detailUrl of [...explicitlyConfiguredDetailUrls].slice(0, this.maxDetails)) {
      if (documents.some(doc => doc.detailUrl === detailUrl)) continue;
      const doc = await this._collectDetail(detailUrl);
      if (doc && doc.publicationDate === date) documents.push(doc);
    }

    return documents;
  }

  async _fetchDailyList(baseUrl, date) {
    const [year, month, day] = date.split('-');
    const formDate = `${day}/${month}/${year}`;
    const body = new URLSearchParams({ cddesde: formDate, cdhasta: formDate }).toString();
    const filterUrl = new URL('/Normas/Filtro', baseUrl).toString();
    const { text } = await fetchText(filterUrl, {
      method: 'POST',
      body,
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: new URL(baseUrl).origin,
        referer: baseUrl,
      },
    });
    return text;
  }

  _extractDetailUrls(html, baseUrl) {
    const urls = new Set();
    const regex = /href=["']([^"']*\/dispositivo\/(?:NL|BO)\/\d+-\d+[^"']*)["']/gi;
    let match;
    while ((match = regex.exec(html)) !== null) {
      urls.add(absolutizeUrl(match[1], baseUrl));
    }
    return [...urls].filter(Boolean);
  }

  _extractListDocuments(html, baseUrl, date) {
    const documents = [];
    const articleRegex = /<article\b[^>]*>([\s\S]*?)<\/article>/gi;
    let match;
    while ((match = articleRegex.exec(html)) !== null) {
      const article = match[1];
      const entity = _firstText(article, /<h4[^>]*>([\s\S]*?)<\/h4>/i);
      const linkMatch = article.match(/<h5[^>]*>\s*<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
      const detailUrl = linkMatch ? absolutizeUrl(linkMatch[1], baseUrl) : null;
      const title = linkMatch ? stripTags(linkMatch[2]) : 'Norma El Peruano';
      const summary = _lastParagraph(article);
      const sourceMatches = findTextKeywords(summary, SOURCE_KEYWORDS.EL_PERUANO, { wholeWords: true });
      const pdfUrl = _inputDataUrl(article, /value=["']Descarga individual["']/i);
      const publicationDate = _ddmmyyyyToIso(stripTags(article).match(/Fecha:\s*(\d{2}\/\d{2}\/\d{4})/i)?.[1]);

      if (publicationDate !== date || sourceMatches.length === 0 || (!pdfUrl && !detailUrl)) continue;
      documents.push({
        source: this.name,
        publicationDate,
        entity,
        section: 'Normas Legales',
        title: summary ? `${title} - ${summary}` : title,
        detailUrl,
        pdfUrl,
        rawMetadata: { sourceList: true, sourceMatches, summary, reviewedText: summary || title },
      });
    }
    return documents;
  }

  async _collectDetail(detailUrl) {
    const { text: html } = await fetchText(detailUrl);
    const nextData = _parseNextData(html);
    const dispositivo = nextData?.props?.pageProps?.dispositivo;

    if (dispositivo) {
      const sourceMatches = findTextKeywords(dispositivo.sumilla, SOURCE_KEYWORDS.EL_PERUANO, { wholeWords: true });
      if (sourceMatches.length === 0 || !dispositivo.urlPDF) return null;

      return {
        source: this.name,
        publicationDate: _yyyymmddToIso(dispositivo.fechaPublicacion),
        entity: dispositivo.institucion || _entityFromTitle(html),
        section: dispositivo.tipoDispositivo || nextData.props.pageProps.tipoPublicacion,
        title: [
          dispositivo.sumilla,
          dispositivo.tipoDispositivo,
          dispositivo.nombreDispositivo,
        ].filter(Boolean).join(' - '),
        detailUrl,
        pdfUrl: dispositivo.urlPDF,
        rawMetadata: { ...dispositivo, sourceMatches, summary: dispositivo.sumilla, reviewedText: dispositivo.sumilla },
      };
    }

    const title = decodeHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || 'Norma El Peruano');
    const publicationDate = _ddmmyyyyToIso(stripTags(html).match(/Fecha de publicación:\s*(\d{2}\/\d{2}\/\d{4})/i)?.[1]);
    const pdfUrl = absolutizeUrl(html.match(/https:\/\/busquedas\.elperuano\.pe\/api\/media\/[^"']+\.PDF\/PDF/i)?.[0], detailUrl);
    const sourceMatches = findTextKeywords(title, SOURCE_KEYWORDS.EL_PERUANO, { wholeWords: true });
    if (sourceMatches.length === 0 || !pdfUrl) return null;

    return {
      source: this.name,
      publicationDate,
      entity: _entityFromTitle(html),
      section: 'Normas Legales',
      title,
      detailUrl,
      pdfUrl,
      rawMetadata: { sourceMatches, summary: title, reviewedText: title },
    };
  }
}

function _parseNextData(html) {
  const match = html.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!match) return null;
  try {
    return JSON.parse(decodeHtml(match[1]));
  } catch {
    return null;
  }
}

function _firstText(html, regex) {
  const match = html.match(regex);
  return match ? stripTags(match[1]) : null;
}

function _yyyymmddToIso(value) {
  if (!/^\d{8}$/.test(value || '')) return null;
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
}

function _ddmmyyyyToIso(value) {
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(value || '')) return null;
  const [day, month, year] = value.split('/');
  return `${year}-${month}-${day}`;
}

function _entityFromTitle(html) {
  const title = decodeHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
  const parts = title.split(' - ');
  return parts.length > 1 ? parts[parts.length - 1].trim() : null;
}

function _lastParagraph(html) {
  const matches = [...html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)];
  const paragraphs = matches.map(match => stripTags(match[1])).filter(Boolean);
  return paragraphs[paragraphs.length - 1] || null;
}

function _inputDataUrl(html, valuePattern) {
  const inputs = [...html.matchAll(/<input\b[^>]*>/gi)].map(match => match[0]);
  const input = inputs.find(tag => valuePattern.test(tag));
  if (!input) return null;
  const url = input.match(/\bdata-url=["']([^"']+)["']/i)?.[1];
  return url ? decodeHtml(url) : null;
}

function _individualPdfUrl(html, detailUrl) {
  const normalized = html.replace(/\\\//g, '/');
  const match = normalized.match(/(?:https?:\/\/[^\s"\\<>]+)?\/api\/archivo\/file\/[^\s"\\<>]+?\.pdf(?:\?[^\s"\\<>]*)?/i);
  return match ? absolutizeUrl(match[0], detailUrl) : null;
}

module.exports = { ElPeruanoAdapter, _individualPdfUrl };
