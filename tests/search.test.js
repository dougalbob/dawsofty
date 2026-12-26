import assert from 'node:assert/strict';
import test from 'node:test';
import { matchesSearch, normalizeSearchText, productSearchText } from '../src/lib/search.js';

const genome = {
  name: 'Genome 2',
  maker: 'Output',
  category: 'Audio software',
  group: 'Library files',
  tags: [{ name: 'content manager' }, { name: 'drum trigger' }, { name: 'stereo imager' }]
};

test('a product is found by a partial name even when tags also match', () => {
  assert.equal(matchesSearch(productSearchText(genome), 'ge'), true);
  assert.equal(matchesSearch(productSearchText(genome), 'genome'), true);
  assert.equal(matchesSearch(productSearchText(genome), 'GENOME 2'), true);
});

test('tag-only and unrelated queries behave as before', () => {
  assert.equal(matchesSearch(productSearchText(genome), 'imager'), true);
  assert.equal(matchesSearch(productSearchText(genome), 'zzz'), false);
  assert.equal(matchesSearch(productSearchText(genome), '   '), true);
});

test('normalisation folds case, accents, no-break and zero-width spaces', () => {
  assert.equal(normalizeSearchText('  Café\u00A0Ｇｅｎｏｍｅ\u200B  '), 'cafe genome');
  assert.equal(matchesSearch('Café Genome', 'cafe ge'), true);
  assert.equal(matchesSearch('Genome\u00A02', 'genome 2'), true);
});

test('missing fields do not break the haystack', () => {
  assert.equal(productSearchText({ name: 'Genome 2' }), 'genome 2');
  assert.equal(matchesSearch(productSearchText({ name: 'Genome 2', tags: null }), 'ge'), true);
});
