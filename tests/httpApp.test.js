'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bearerAuth, createApp } = require('../src/http/app');

test('createApp builds the HTTP API', () => {
  assert.equal(typeof createApp({ apiToken: 'test-token' }), 'function');
});

test('bearerAuth protects v1 routes', () => {
  let response;
  const res = {
    status(code) {
      response = { code };
      return this;
    },
    json(body) {
      response.body = body;
    },
  };

  bearerAuth('test-token')({ get: () => null }, res, () => assert.fail('next should not run'));
  assert.deepEqual(response, { code: 401, body: { error: 'UNAUTHORIZED' } });

  let called = false;
  bearerAuth('test-token')({ get: () => 'Bearer test-token' }, res, () => { called = true; });
  assert.equal(called, true);
});
