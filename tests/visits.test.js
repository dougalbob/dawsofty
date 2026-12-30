import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { closeDatabaseForTests, getDatabase } from '../src/lib/server/database.js';
import { recordVisit, VISIT_GAP_MS } from '../src/lib/server/visits.js';

test('visits track the previous visit, keep it steady through refreshes, and roll over after a gap', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-visits-'));
  const old = { dir: process.env.SOUNDVAULT_DATA_DIR, db: process.env.SOUNDVAULT_DB_PATH };
  process.env.SOUNDVAULT_DATA_DIR = directory;
  process.env.SOUNDVAULT_DB_PATH = path.join(directory, 'soundvault.sqlite');
  try {
    const db = getDatabase();
    const at = (minutes) => new Date(Date.UTC(2026, 11, 1, 9, 0) + minutes * 60000);
    const email = 'listener@example.test';

    // First ever visit: nothing before it.
    assert.equal(recordVisit(email, db, at(0)), null);
    // A refresh a few minutes later is the same visit, still with no previous visit.
    assert.equal(recordVisit(email, db, at(5)), null);
    // Reloads spaced within the gap keep one visit going.
    assert.equal(recordVisit(email, db, at(5 + VISIT_GAP_MS / 60000 - 1)), null);

    // Back after a long absence: the last load of the earlier visit is the reference point.
    const lastLoad = at(5 + VISIT_GAP_MS / 60000 - 1).toISOString();
    const returned = at(60 * 24 * 14);
    assert.equal(recordVisit(email, db, returned), lastLoad);
    // Refreshing during that new visit keeps the same reference point (the list does not shrink).
    assert.equal(recordVisit(email, db, new Date(returned.getTime() + 60000)), lastLoad);
    assert.equal(recordVisit(email, db, new Date(returned.getTime() + 120000)), lastLoad);

    // Anonymous loads (dev or demo without an identity) record nothing.
    assert.equal(recordVisit(null, db, at(0)), null);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM user_visits').get().count, 1);
  } finally {
    closeDatabaseForTests();
    if (old.dir === undefined) delete process.env.SOUNDVAULT_DATA_DIR; else process.env.SOUNDVAULT_DATA_DIR = old.dir;
    if (old.db === undefined) delete process.env.SOUNDVAULT_DB_PATH; else process.env.SOUNDVAULT_DB_PATH = old.db;
    await rm(directory, { recursive: true, force: true });
  }
});
