'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isMailConfigured } = require('../src/email/mailer');

test('isMailConfigured accepts a recipient supplied by the API request', () => {
  const original = {
    SMTP_HOST: process.env.SMTP_HOST,
    MAIL_FROM: process.env.MAIL_FROM,
    MAIL_TO: process.env.MAIL_TO,
  };
  process.env.SMTP_HOST = 'smtp.example.test';
  process.env.MAIL_FROM = 'bot@example.test';
  delete process.env.MAIL_TO;

  try {
    assert.equal(isMailConfigured('recipient@example.test'), true);
    assert.equal(isMailConfigured(), false);
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
