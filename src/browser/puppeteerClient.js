'use strict';

const puppeteer = require('puppeteer');

async function createBrowser() {
  return puppeteer.launch({
    headless: process.env.HEADLESS !== 'false',
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
}

async function createPage(browser) {
  const page = await browser.newPage();
  await page.setDefaultNavigationTimeout(Number(process.env.PUPPETEER_TIMEOUT_MS) || 60_000);
  return page;
}

module.exports = { createBrowser, createPage };
