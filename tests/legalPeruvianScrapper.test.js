'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'legal-scraper-test-'));
process.env.DATABASE_URL = path.join(tempRoot, 'legal-scraper.sqlite');

const { LegalPeruvianScrapper } = require('../src/engine/LegalPeruvianScrapper');

test('run creates a daily directory for each active source without documents', async () => {
  const downloadDir = path.join(tempRoot, 'downloads');
  const emptyAdapter = name => ({
    name,
    collectDailyDocuments: async () => [],
  });
  const scrapper = new LegalPeruvianScrapper({
    elPeruanoAdapter: emptyAdapter('EL_PERUANO'),
    osiptelAdapter: emptyAdapter('OSIPTEL'),
    downloadDir,
  });

  const result = await scrapper.run('2026-06-01');

  assert.equal(result.documents.length, 0);
  assert.equal(fs.existsSync(path.join(downloadDir, '2026-06-01', 'EL_PERUANO')), true);
  assert.equal(fs.existsSync(path.join(downloadDir, '2026-06-01', 'OSIPTEL')), true);
});
