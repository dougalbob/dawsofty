import assert from 'node:assert/strict';
import test from 'node:test';
import { demoCreatedAt, recentlyAddedNote, summarizeRecentlyAdded } from '../src/lib/recently-added.js';

// Addition dates are catalogue dates, deliberately unrelated to software release dates.
const day = (iso) => new Date(`${iso}T12:00:00.000Z`).toISOString();
function library(count, startDay = 1) {
  return Array.from({ length: count }, (_, index) => ({
    id: `p${index}`,
    name: `Product ${String(index).padStart(2, '0')}`,
    date: '2024-03-01',
    createdAt: day(`2026-12-${String(startDay + index).padStart(2, '0')}`)
  }));
}

test('a first visit shows the ten most recent additions, newest first, whatever their release dates', () => {
  const products = library(14);
  const summary = summarizeRecentlyAdded(products, null);
  assert.equal(summary.mode, 'first');
  assert.equal(summary.items.length, 10);
  assert.deepEqual(summary.items.map((product) => product.id), ['p13', 'p12', 'p11', 'p10', 'p9', 'p8', 'p7', 'p6', 'p5', 'p4']);
  assert.equal(summary.newCount, 0);
});

test('fewer new additions than the minimum still shows the ten most recent', () => {
  const products = library(15);
  const summary = summarizeRecentlyAdded(products, day('2026-12-12'));
  assert.equal(summary.mode, 'partial');
  assert.equal(summary.newCount, 3);
  assert.equal(summary.items.length, 10);
  assert.equal(summary.items[0].id, 'p14');
});

test('nothing new since the last visit still shows the ten most recent, labelled as quiet', () => {
  const products = library(12);
  const summary = summarizeRecentlyAdded(products, day('2026-12-31'));
  assert.equal(summary.mode, 'quiet');
  assert.equal(summary.newCount, 0);
  assert.equal(summary.items.length, 10);
});

test('more than ten additions since the last visit shows every one of them', () => {
  const products = library(25);
  // Since 5 Dec: additions on 6..25 Dec, which is 20 products.
  const summary = summarizeRecentlyAdded(products, day('2026-12-05'));
  assert.equal(summary.mode, 'all');
  assert.equal(summary.newCount, 20);
  assert.equal(summary.items.length, 20);
  assert.equal(summary.items.at(-1).id, 'p5');
});

test('exactly ten additions since the last visit shows those ten, not a padded list', () => {
  const products = library(20);
  const summary = summarizeRecentlyAdded(products, day('2026-12-10'));
  assert.equal(summary.newCount, 10);
  assert.equal(summary.items.length, 10);
  assert.equal(summary.mode, 'all');
});

test('products without an addition date are never listed as recent', () => {
  const products = [
    { id: 'undated', name: 'Undated', createdAt: '' },
    { id: 'dated', name: 'Dated', createdAt: day('2026-12-01') }
  ];
  assert.deepEqual(summarizeRecentlyAdded(products, null).items.map((product) => product.id), ['dated']);
});

test('ties on addition time fall back to name order, and the input is not mutated', () => {
  const same = day('2026-12-20');
  const products = [
    { id: 'b', name: 'Bravo', createdAt: same },
    { id: 'a', name: 'Alpha', createdAt: same }
  ];
  assert.deepEqual(summarizeRecentlyAdded(products, null).items.map((product) => product.id), ['a', 'b']);
  assert.deepEqual(products.map((product) => product.id), ['b', 'a']);
});

test('an unreadable previous visit is treated like a first visit', () => {
  assert.equal(summarizeRecentlyAdded(library(3), 'not a date').mode, 'first');
});

test('the heading note matches each mode', () => {
  const products = library(25);
  assert.equal(recentlyAddedNote(summarizeRecentlyAdded(products, day('2026-12-05'))), 'All 20 products added since your last visit.');
  assert.match(recentlyAddedNote(summarizeRecentlyAdded(products, day('2026-12-23'))), /^2 products added since your last visit/);
  assert.match(recentlyAddedNote(summarizeRecentlyAdded(products, day('2026-12-31'))), /^Nothing new since your last visit/);
  assert.match(recentlyAddedNote(summarizeRecentlyAdded(products, null)), /^The 10 most recent additions/);
});

test('demo dates are stable, newest first, and valid', () => {
  assert.equal(demoCreatedAt(3), demoCreatedAt(3));
  assert.ok(Date.parse(demoCreatedAt(0)) > Date.parse(demoCreatedAt(1)));
  assert.ok(!Number.isNaN(Date.parse(demoCreatedAt(40))));
});
