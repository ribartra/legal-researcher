'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { signWebhookPayload, validateWebhookUrl } = require('../src/webhook/client');

test('signWebhookPayload returns the shared internal token', () => {
  assert.equal(signWebhookPayload('{"event":"RUN_STARTED"}', 'secret'), 'secret');
});

test('validateWebhookUrl requires HTTPS', () => {
  assert.doesNotThrow(() => validateWebhookUrl('https://cliente.example/webhook'));
  assert.throws(() => validateWebhookUrl('http://cliente.example/webhook'), /HTTPS/);
});
