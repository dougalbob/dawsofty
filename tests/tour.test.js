import assert from 'node:assert/strict';
import test from 'node:test';
import { TOUR_STORAGE_KEY, buildTourSteps, hasCompletedTour, markTourCompleted } from '../src/lib/tour.js';

function memoryStorage() {
  const data = new Map();
  return {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, String(value)); }
  };
}

test('full user tour includes personal tracking, Tailscale download tip, and replay step without admin steps or Secure DNS', () => {
  const steps = buildTourSteps({
    canUsePersonalTracking: true,
    hasDownloads: true,
    hasSampleProduct: true,
    hasProductFiles: true
  });

  assert.deepEqual(
    steps.map((step) => step.id),
    ['welcome', 'library-nav', 'search', 'tags', 'views', 'personal', 'detail-files', 'detail-install', 'help']
  );

  const downloadStep = steps.find((step) => step.id === 'detail-files');
  assert.match(downloadStep.body, /Tailscale/i);
  assert.doesNotMatch(downloadStep.body, /secure dns|brave/i);
  assert.equal(steps.some((step) => /admin/i.test(step.id)), false);
});

test('tour adapts cleanly when personal tracking, downloads, or sample products are unavailable', () => {
  const basic = buildTourSteps({
    canUsePersonalTracking: false,
    hasDownloads: false,
    hasSampleProduct: false,
    hasProductFiles: false
  });
  assert.deepEqual(basic.map((step) => step.id), ['welcome', 'library-nav', 'search', 'tags', 'views', 'help']);

  const noDownloads = buildTourSteps({
    canUsePersonalTracking: false,
    hasDownloads: false,
    hasSampleProduct: true,
    hasProductFiles: true
  });
  const filesStep = noDownloads.find((step) => step.id === 'detail-files');
  assert.equal(filesStep.title, 'Files in each product');
  assert.doesNotMatch(filesStep.body, /Tailscale/i);

  const noFiles = buildTourSteps({
    canUsePersonalTracking: false,
    hasDownloads: false,
    hasSampleProduct: true,
    hasProductFiles: false
  });
  assert.equal(noFiles.some((step) => step.id === 'detail-files'), false);
  assert.equal(noFiles.some((step) => step.id === 'detail-install'), true);
});

test('tour completion persistence handles normal and unavailable storage', () => {
  const storage = memoryStorage();
  assert.equal(hasCompletedTour(storage), false);
  markTourCompleted(storage);
  assert.equal(storage.getItem(TOUR_STORAGE_KEY), '1');
  assert.equal(hasCompletedTour(storage), true);

  const broken = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); }
  };
  assert.equal(hasCompletedTour(broken), false);
  assert.doesNotThrow(() => markTourCompleted(broken));
});
