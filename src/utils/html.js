'use strict';

const entities = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  deg: '°',
};

function decodeHtml(input = '') {
  return String(input)
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (_, name) => entities[name] ?? `&${name};`);
}

function stripTags(input = '') {
  return decodeHtml(String(input).replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim());
}

function absolutizeUrl(url, baseUrl) {
  if (!url) return null;
  try {
    return new URL(decodeHtml(url), baseUrl).toString();
  } catch {
    return null;
  }
}

module.exports = { decodeHtml, stripTags, absolutizeUrl };
