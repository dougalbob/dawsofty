import assert from 'node:assert/strict';
import test from 'node:test';
import {
  categoryBarWidthPercent,
  featuredSnapshotDelta,
  splitLibraryCategories
} from '../src/lib/metrics-display.js';

const GB = 1024 ** 3;

test('linear bar widths are proportional and log widths compress the range', () => {
  const max = 100 * GB;
  assert.equal(categoryBarWidthPercent(max, max, 'linear'), 100);
  assert.equal(categoryBarWidthPercent(1 * GB, max, 'linear'), 1);
  const logWidth = categoryBarWidthPercent(1 * GB, max, 'log');
  assert.ok(logWidth > 70, `expected a wide log bar for 1% of max, got ${logWidth}`);
  assert.ok(logWidth > categoryBarWidthPercent(1 * GB, max, 'linear') * 5);
  assert.equal(categoryBarWidthPercent(max, max, 'log'), 100);
  assert.equal(categoryBarWidthPercent(0, max, 'log'), 0);
  assert.equal(categoryBarWidthPercent(1 * GB, 0, 'linear'), 0);
  // Tiny non-zero values stay barely visible instead of vanishing.
  assert.equal(categoryBarWidthPercent(1 * GB, 100000 * GB, 'linear'), 0.5);
});

test('categories split into Sample libraries (Drums, Native Instruments) and Audio Software', () => {
  const categories = [
    { name: 'Native Instruments', filesBytes: 20 * GB },
    { name: 'Drums', filesBytes: 9 * GB },
    { name: 'DAWs', filesBytes: 2 * GB },
    { name: 'Audio Utilities', filesBytes: 1 * GB }
  ];
  const groups = splitLibraryCategories(categories);
  assert.deepEqual(groups.sampleLibraries.map((entry) => entry.name), ['Drums', 'Native Instruments']);
  assert.deepEqual(groups.audioSoftware.map((entry) => entry.name), ['DAWs', 'Audio Utilities']);
  assert.equal(groups.sampleFilesBytes, 29 * GB);
  assert.equal(groups.audioFilesBytes, 3 * GB);

  const withoutNi = splitLibraryCategories([
    { name: 'Audio Utilities', filesBytes: 20 * GB },
    { name: 'Drums', filesBytes: 9 * GB }
  ]);
  assert.deepEqual(withoutNi.sampleLibraries.map((entry) => entry.name), ['Drums']);
  assert.deepEqual(withoutNi.audioSoftware.map((entry) => entry.name), ['Audio Utilities']);

  assert.deepEqual(splitLibraryCategories([]), {
    sampleLibraries: [], audioSoftware: [], sampleFilesBytes: 0, audioFilesBytes: 0
  });
});

test('featured snapshot delta compares first and last recorded category sizes', () => {
  const snapshots = [
    { takenAt: '2026-12-23T10:00:00.000Z', categories: { Drums: { filesBytes: 100 * GB } } },
    { takenAt: '2027-01-23T10:00:00.000Z', categories: { Drums: { filesBytes: 130 * GB } } }
  ];
  assert.deepEqual(featuredSnapshotDelta(snapshots, 'Drums'), {
    fromTakenAt: '2026-12-23T10:00:00.000Z',
    toTakenAt: '2027-01-23T10:00:00.000Z',
    fromBytes: 100 * GB,
    toBytes: 130 * GB,
    deltaBytes: 30 * GB,
    percent: 30
  });
  assert.equal(featuredSnapshotDelta(snapshots.slice(0, 1), 'Drums'), null);
  assert.equal(featuredSnapshotDelta(snapshots, 'Native Instruments'), null);
  assert.equal(featuredSnapshotDelta([], 'Drums'), null);
});
