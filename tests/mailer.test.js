'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { _sendWithRetry, isMailConfigured } = require('../src/email/mailer');

test('isMailConfigured requires recipient from environment', () => {
  const original = {
    SMTP_HOST: process.env.SMTP_HOST,
    MAIL_FROM: process.env.MAIL_FROM,
    MAIL_TO: process.env.MAIL_TO,
  };
  process.env.SMTP_HOST = 'smtp.example.test';
  process.env.MAIL_FROM = 'bot@example.test';
  delete process.env.MAIL_TO;

  try {
    assert.equal(isMailConfigured(), false);
    process.env.MAIL_TO = 'recipient@example.test';
    assert.equal(isMailConfigured(), true);
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('sendWithRetry retries failed email sends before succeeding', async () => {
  let attempts = 0;

  await _sendWithRetry(async () => {
    attempts += 1;
    if (attempts < 3) throw new Error('temporary');
  }, {
    providerName: 'test',
    maxAttempts: 3,
    initialDelayMs: 0,
  });

  assert.equal(attempts, 3);
});

test('sendWithRetry throws after exhausting attempts', async () => {
  let attempts = 0;

  await assert.rejects(
    () => _sendWithRetry(async () => {
      attempts += 1;
      throw new Error('permanent');
    }, {
      providerName: 'test',
      maxAttempts: 2,
      initialDelayMs: 0,
    }),
    /permanent/,
  );

  assert.equal(attempts, 2);
});
