'use strict';

const http = require('http');
const https = require('https');

const USER_AGENT = 'legal-scraper/0.1 (+https://github.com/local/legal-researcher)';

function fetchBuffer(url, { maxRedirects = 5, headers = {}, method = 'GET', body = null } = {}) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const client = target.protocol === 'https:' ? https : http;

    const req = client.request(target, {
      method,
      headers: {
        'user-agent': USER_AGENT,
        accept: '*/*',
        ...(body ? { 'content-length': Buffer.byteLength(body) } : {}),
        ...headers,
      },
    }, res => {
      const status = res.statusCode ?? 0;
      const location = res.headers.location;

      if ([301, 302, 303, 307, 308].includes(status) && location) {
        res.resume();
        if (maxRedirects <= 0) {
          reject(new Error(`Too many redirects while fetching ${url}`));
          return;
        }
        fetchBuffer(new URL(location, target).toString(), { maxRedirects: maxRedirects - 1, headers, method: 'GET' })
          .then(resolve, reject);
        return;
      }

      if (status < 200 || status >= 300) {
        res.resume();
        reject(new Error(`HTTP ${status} fetching ${url}`));
        return;
      }

      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({
        buffer: Buffer.concat(chunks),
        finalUrl: target.toString(),
        headers: res.headers,
      }));
    });

    req.setTimeout(Number(process.env.HTTP_TIMEOUT_MS) || 60_000, () => {
      req.destroy(new Error(`Timeout fetching ${url}`));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function fetchText(url, options = {}) {
  const { buffer, finalUrl, headers } = await fetchBuffer(url, {
    ...options,
    headers: {
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      ...(options.headers || {}),
    },
  });
  return {
    text: buffer.toString('utf8'),
    finalUrl,
    headers,
  };
}

module.exports = { fetchBuffer, fetchText };
