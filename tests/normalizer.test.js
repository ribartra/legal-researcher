'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeText } = require('../src/matching/normalizer');

test('normalizeText lowercases, removes accents, and collapses spaces', () => {
  assert.equal(
    normalizeText('  Telecomunicaciones  MÓVILES\n y  Radiodifusión '),
    'telecomunicaciones moviles y radiodifusion',
  );
});
