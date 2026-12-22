import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { TOUR_STORAGE_KEY, buildTourSteps, hasCompletedTour, markTourCompleted } from '../src/lib/tour.js';

function memoryStorage() {
  const data = new Map();
  return {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, String(value)); }
  };
}

const FULL_USER = {
  canUsePersonalTracking: true,
  canUseWishes: true,
  canUseTickets: true,
  isAdmin: false,
  hasDownloads: true,
  hasSampleProduct: true,
  hasProductFiles: true
};

test('full user tour covers wishes, themes, tickets, and the bell, with the Tailscale tip and no admin steps', () => {
  const steps = buildTourSteps(FULL_USER);

  assert.deepEqual(
    steps.map((step) => step.id),
    [
      'welcome',
      'library-nav',
      'search',
      'tags',
      'views',
      'personal',
      'wishlist',
      'themes',
      'detail-files',
      'detail-install',
      'detail-ticket',
      'notifications',
      'help'
    ]
  );

  const wish = steps.find((step) => step.id === 'wishlist');
  assert.match(wish.body, /I want this too/i);
  assert.match(wish.body, /Available/);
  assert.match(wish.body, /Declined/);
  assert.equal(wish.target, '[data-tour="wish-nav"]');

  const themes = steps.find((step) => step.id === 'themes');
  for (const name of ['Studio', 'Synthwave', 'Tape Deck', 'Velvet', 'Daylight']) {
    assert.match(themes.body, new RegExp(name));
  }

  const ticket = steps.find((step) => step.id === 'detail-ticket');
  assert.match(ticket.body, /Raise Ticket/);
  assert.match(ticket.body, /R2R tools/);
  assert.match(ticket.body, /JPG screenshots/);
  assert.equal(ticket.view, 'detail');

  const downloadStep = steps.find((step) => step.id === 'detail-files');
  assert.match(downloadStep.body, /Tailscale/i);
  assert.match(downloadStep.body, /30 minutes count as a single start/);
  assert.doesNotMatch(downloadStep.body, /secure dns|brave/i);

  const detailStep = steps.find((step) => step.id === 'detail-install');
  assert.match(detailStep.body, /release group/);
  assert.match(detailStep.body, /start expanded/);
  assert.match(detailStep.body, /JPG/);

  assert.equal(steps.some((step) => /admin/i.test(step.id)), false);
});

test('admin tour adds the editor and admin-tools steps and bulk-tag guidance in list view', () => {
  const steps = buildTourSteps({ ...FULL_USER, isAdmin: true });

  assert.deepEqual(
    steps.map((step) => step.id),
    [
      'welcome',
      'library-nav',
      'search',
      'tags',
      'views',
      'personal',
      'wishlist',
      'themes',
      'detail-files',
      'detail-install',
      'admin-editor',
      'detail-ticket',
      'notifications',
      'admin-tools',
      'help'
    ]
  );

  const views = steps.find((step) => step.id === 'views');
  assert.match(views.body, /bulk|tick products/i);
  assert.match(views.body, /created inline/);

  const editor = steps.find((step) => step.id === 'admin-editor');
  assert.equal(editor.view, 'detail');
  assert.equal(editor.target, '[data-tour="detail-edit"]');
  assert.match(editor.body, /Folder image/);
  assert.match(editor.body, /Tested successful install/);

  const adminTools = steps.find((step) => step.id === 'admin-tools');
  assert.match(adminTools.body, /Metadata audit/);
  assert.match(adminTools.body, /Metadata review/);
  assert.match(adminTools.body, /[Bb]ackup/);
  assert.match(adminTools.body, /EUR→GBP/);
});

test('tour adapts cleanly when personal tracking, wishes, tickets, downloads, or sample products are unavailable', () => {
  const basic = buildTourSteps({});
  assert.deepEqual(basic.map((step) => step.id), ['welcome', 'library-nav', 'search', 'tags', 'views', 'themes', 'help']);
  assert.equal(basic.some((step) => step.id === 'wishlist'), false);
  assert.equal(basic.some((step) => step.id === 'notifications'), false);

  const noDownloads = buildTourSteps({
    ...FULL_USER,
    hasDownloads: false
  });
  const filesStep = noDownloads.find((step) => step.id === 'detail-files');
  assert.equal(filesStep.title, 'Files in each product');
  assert.doesNotMatch(filesStep.body, /Tailscale/i);

  const noFiles = buildTourSteps({
    ...FULL_USER,
    hasDownloads: false,
    hasProductFiles: false
  });
  assert.equal(noFiles.some((step) => step.id === 'detail-files'), false);
  assert.equal(noFiles.some((step) => step.id === 'detail-install'), true);

  // Without a sample product there is nowhere to highlight the ticket or
  // editor buttons, but the always-visible bell step still applies.
  const noSample = buildTourSteps({ ...FULL_USER, isAdmin: true, hasSampleProduct: false, hasProductFiles: false });
  assert.equal(noSample.some((step) => step.id === 'detail-ticket'), false);
  assert.equal(noSample.some((step) => step.id === 'admin-editor'), false);
  assert.equal(noSample.some((step) => step.id === 'notifications'), true);
  assert.equal(noSample.some((step) => step.id === 'admin-tools'), true);
});

test('every tour highlight target exists in the app markup', () => {
  const app = readFileSync(new URL('../src/App.svelte', import.meta.url), 'utf8');
  const bell = readFileSync(new URL('../src/lib/NotificationBell.svelte', import.meta.url), 'utf8');
  const markup = app + bell;

  const steps = buildTourSteps({ ...FULL_USER, isAdmin: true });
  for (const step of steps) {
    if (!step.target) continue;
    const match = step.target.match(/\[data-tour="([^"]+)"\]/);
    assert.ok(match, `${step.id} target should be a data-tour selector`);
    assert.ok(markup.includes(`data-tour="${match[1]}"`), `${step.id} highlights missing anchor ${match[1]}`);
  }
});

test('tour completion persistence handles normal and unavailable storage, under the refreshed v2 key', () => {
  assert.equal(TOUR_STORAGE_KEY, 'soundvault-tour-completed-v2');

  const storage = memoryStorage();
  assert.equal(hasCompletedTour(storage), false);
  markTourCompleted(storage);
  assert.equal(storage.getItem(TOUR_STORAGE_KEY), '1');
  assert.equal(hasCompletedTour(storage), true);

  // Completing the original v1 tour does not count towards the refreshed tour.
  const legacy = memoryStorage();
  legacy.setItem('soundvault-tour-completed-v1', '1');
  assert.equal(hasCompletedTour(legacy), false);

  const broken = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); }
  };
  assert.equal(hasCompletedTour(broken), false);
  assert.doesNotThrow(() => markTourCompleted(broken));
});
