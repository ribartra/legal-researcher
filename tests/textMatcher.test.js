'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { findTextKeywords } = require('../src/matching/textMatcher');

test('findTextKeywords finds terms without depending on accents or case', () => {
  assert.deepEqual(
    findTextKeywords('PROTECCION DE DATOS PERSONALES para telefonia movil', [
      'protección de datos personales',
      'telefonía móvil',
      'prepago',
    ]),
    ['protección de datos personales', 'telefonía móvil'],
  );
});
