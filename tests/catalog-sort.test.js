import assert from 'node:assert/strict';
import test from 'node:test';
import { orderProductsByCategory, sortCatalogProducts } from '../src/lib/catalog-sort.js';

const products = [
  { id: 'c', name: 'EZX 10', category: 'Drums', maker: 'Toontrack', size: '10 GB' },
  { id: 'a', name: 'EZX 2', category: 'Drums', maker: 'Toontrack', size: '900 MB' },
  { id: 'b', name: 'Amp', category: 'Guitar', maker: 'Neural DSP', archiveSizeBytes: 2 * 1024 ** 3, size: '2.0 GB' },
  { id: 'd', name: 'No archive', category: 'Utilities', maker: '', size: '—' }
];

test('catalogue text sorting is natural, case-insensitive, reversible, and non-mutating', () => {
  const sortedAscending = sortCatalogProducts(products, 'product', 'asc');
  const sortedDescending = sortCatalogProducts(products, 'product', 'desc');

  assert.deepEqual(sortedAscending.map((product) => product.id), ['b', 'a', 'c', 'd']);
  assert.deepEqual(sortedDescending.map((product) => product.id), ['d', 'c', 'a', 'b']);
  assert.deepEqual(products.map((product) => product.id), ['c', 'a', 'b', 'd']);
});

test('category and developer sorting puts blank values last in either direction', () => {
  assert.deepEqual(sortCatalogProducts(products, 'category', 'asc').map((product) => product.id), ['a', 'c', 'b', 'd']);
  assert.deepEqual(sortCatalogProducts(products, 'developer', 'desc').map((product) => product.id), ['a', 'c', 'b', 'd']);
});

test('archive-size sorting compares bytes, parses demo size labels, and keeps unknown sizes last', () => {
  const withDifferentUnits = [
    { id: 'gb', name: 'GB item', size: '1 GB' },
    { id: 'mb', name: 'MB item', size: '900 MB' },
    { id: 'raw', name: 'Raw item', archiveSizeBytes: 2 * 1024 ** 3, size: '2 GB' },
    { id: 'none', name: 'Unknown item', size: '—' }
  ];

  assert.deepEqual(sortCatalogProducts(withDifferentUnits, 'size', 'asc').map((product) => product.id), ['mb', 'gb', 'raw', 'none']);
  assert.deepEqual(sortCatalogProducts(withDifferentUnits, 'size', 'desc').map((product) => product.id), ['raw', 'gb', 'mb', 'none']);
});

test('detail paging order follows nav-bar categories, then product name within each category', () => {
  const catalogue = [
    { id: 'daw', name: 'Cubase 16', category: 'DAWs', relativePath: 'DAWs/Cubase 16' },
    { id: 'au-10', name: 'EZX 10', category: 'Audio Utilities', relativePath: 'Audio Utilities/EZX 10' },
    { id: 'au-2', name: 'EZX 2', category: 'Audio Utilities', relativePath: 'Audio Utilities/EZX 2' },
    { id: 'comp', name: 'Scaler 3', category: 'Composing Tools', relativePath: 'Composing Tools/Scaler 3' },
    { id: 'blank', name: 'Mystery', category: '', relativePath: 'Mystery' }
  ];

  // Audio Utilities (natural name order) -> first Composing Tools product ->
  // DAWs -> blank category last. Stepping Next from au-10 lands on comp.
  assert.deepEqual(
    orderProductsByCategory(catalogue).map((product) => product.id),
    ['au-2', 'au-10', 'comp', 'daw', 'blank']
  );
  // The original array is not mutated.
  assert.deepEqual(catalogue.map((product) => product.id), ['daw', 'au-10', 'au-2', 'comp', 'blank']);
});
