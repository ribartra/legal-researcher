'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { findKeywordMatches } = require('../src/matching/keywordMatcher');

test('findKeywordMatches finds accent-insensitive terms by page', () => {
  const matches = findKeywordMatches(
    [{ pageNumber: 2, text: 'Se modifica la telefonía móvil y la protección de datos personales.' }],
    [
      { category: 'telecomunicaciones', value: 'telefonia movil' },
      { category: 'datos', value: 'protección de datos personales' },
      { category: 'missing', value: 'espectro radioeléctrico' },
    ],
  );

  assert.deepEqual(matches.map(match => [match.pageNumber, match.keyword, match.category]), [
    [2, 'telefonia movil', 'telecomunicaciones'],
    [2, 'protección de datos personales', 'datos'],
  ]);
  assert.match(matches[0].snippet, /telefonía móvil/i);
});
