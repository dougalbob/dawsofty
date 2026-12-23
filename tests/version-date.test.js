import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { listProducts } from '../src/lib/server/catalog.js';
import { openDatabase } from '../src/lib/server/database.js';

test('startup migration converts stored dd/mm/yyyy version dates to ISO and leaves other values untouched', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-version-date-test-'));
  const dbPath = path.join(directory, 'soundvault.sqlite');
  try {
    const now = new Date().toISOString();
    const seed = openDatabase(dbPath);
    const insert = seed.prepare(`
      INSERT INTO products (id, relative_path, name, software_date, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    // Rows as the old free-text field stored them, inserted after the first open.
    insert.run('uk', 'Category/UK', 'UK date', '31/12/2026', 1, now, now);
    insert.run('dots', 'Category/Dots', 'Dotted date', '05.01.2026', 1, now, now);
    insert.run('iso', 'Category/Iso', 'ISO date', '2026-03-04', 1, now, now);
    insert.run('blank', 'Category/Blank', 'Blank date', '', 1, now, now);
    insert.run('free', 'Category/Free', 'Free text', '2.4.1', 1, now, now);
    insert.run('impossible', 'Category/Impossible', 'Impossible date', '31/02/2026', 1, now, now);
    insert.run('inactive-uk', 'Category/Inactive', 'Inactive UK date', '01/01/2025', 0, now, now);
    seed.close();

    // Reopening runs the migration, exactly as a container restart would.
    const db = openDatabase(dbPath);
    try {
      const stored = Object.fromEntries(
        db.prepare('SELECT id, software_date FROM products').all().map((row) => [row.id, row.software_date])
      );
      assert.deepEqual(stored, {
        uk: '2026-12-31',
        dots: '2026-01-05',
        iso: '2026-03-04',
        blank: '',
        free: '2.4.1',
        impossible: '31/02/2026',
        'inactive-uk': '2025-01-01'
      });
      assert.ok(db.prepare('SELECT version FROM schema_migrations WHERE version = 15').get());

      const product = listProducts(db).find((item) => item.id === 'uk');
      assert.equal(product.date, '2026-12-31');
    } finally {
      db.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
