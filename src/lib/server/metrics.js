import { randomUUID } from 'node:crypto';
import { getDatabase } from './database.js';

// Library metrics for the metrics page (all signed-in users).
//
// "Size on disk" counts every file the scanner catalogued for a product
// (files_json sizes), not just .rar/.zip archives, so extracted libraries
// count at their real size. The backup folder inside the library and hidden
// files are excluded by the scanner, so they never appear here.
//
// Growth is reconstructed from scan history:
// - added in a month: products whose created_at (first scan that saw them)
//   falls in that month, including products since removed;
// - removed in a month: inactive products in the month of the first
//   successful scan after their last_seen scan (when their absence was
//   discovered);
// - active product count at month end: products_found of the last
//   successful scan in that month (carried forward over scan-free months).
// Historical sizes were not recorded, so size-over-time comes from
// library_snapshots recorded on each successful scan from now on (plus a
// baseline snapshot taken on the first metrics request).

function monthKeyOf(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthWindowEnding(now, months = 12) {
  const keys = [];
  const cursor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  for (let index = 0; index < months; index += 1) {
    keys.unshift(monthKeyOf(cursor));
    cursor.setUTCMonth(cursor.getUTCMonth() - 1);
  }
  return keys;
}

function filesBytesOf(row) {
  try {
    const files = JSON.parse(row.files_json || '[]');
    return files.reduce((total, file) => total + (Number(file.sizeBytes) || 0), 0);
  } catch {
    return 0;
  }
}

function fileCountOf(row) {
  try {
    return JSON.parse(row.files_json || '[]').length;
  } catch {
    return 0;
  }
}

// Aggregates over currently active products: totals, per-category and
// per-developer rollups, and the largest products. Shared by the metrics
// response and the baseline snapshot.
function aggregateActiveProducts(db) {
  const rows = db.prepare(`
    SELECT products.id, products.name, products.category_path_json, products.files_json,
      products.archive_size_bytes,
      COALESCE(NULLIF(developers.name, ''), products.developer_name, '') AS maker
    FROM products
    LEFT JOIN developers ON developers.id = products.developer_id
    WHERE products.active = 1
  `).all();

  const categories = new Map();
  const developers = new Map();
  const enriched = [];
  let archiveBytes = 0;
  let filesBytes = 0;
  let fileCount = 0;

  for (const row of rows) {
    let categoryPath = [];
    try { categoryPath = JSON.parse(row.category_path_json || '[]'); } catch { categoryPath = []; }
    const category = categoryPath[0] || 'Uncategorized';
    const productFilesBytes = filesBytesOf(row);
    const productArchiveBytes = Number(row.archive_size_bytes) || 0;
    const productFileCount = fileCountOf(row);
    const maker = row.maker || 'No developer';
    enriched.push({
      id: row.id, name: row.name, category, maker,
      archiveBytes: productArchiveBytes, filesBytes: productFilesBytes, fileCount: productFileCount
    });
    archiveBytes += productArchiveBytes;
    filesBytes += productFilesBytes;
    fileCount += productFileCount;

    const categoryTotals = categories.get(category) || { name: category, products: 0, files: 0, archiveBytes: 0, filesBytes: 0 };
    categoryTotals.products += 1;
    categoryTotals.files += productFileCount;
    categoryTotals.archiveBytes += productArchiveBytes;
    categoryTotals.filesBytes += productFilesBytes;
    categories.set(category, categoryTotals);

    const developerTotals = developers.get(maker) || { name: maker, products: 0, archiveBytes: 0, filesBytes: 0 };
    developerTotals.products += 1;
    developerTotals.archiveBytes += productArchiveBytes;
    developerTotals.filesBytes += productFilesBytes;
    developers.set(maker, developerTotals);
  }

  const byFilesDesc = (left, right) =>
    right.filesBytes - left.filesBytes || left.name.localeCompare(right.name);
  return {
    enriched,
    totals: {
      products: rows.length,
      archiveBytes,
      filesBytes,
      files: fileCount,
      categories: categories.size,
      developers: [...developers.keys()].filter((name) => name !== 'No developer').length
    },
    categories: [...categories.values()]
      .map((category) => ({ ...category, share: filesBytes ? category.filesBytes / filesBytes : 0 }))
      .sort(byFilesDesc),
    developers: [...developers.values()].sort(byFilesDesc),
    largestProducts: [...enriched].sort(byFilesDesc).slice(0, 10)
  };
}

export function recordLibrarySnapshot(db, { scanRunId = null, takenAt, productsFound, archiveBytes, filesBytes, categories }) {
  if (!db.pragma('table_info(library_snapshots)').length) return false;
  db.prepare(`
    INSERT OR IGNORE INTO library_snapshots
      (id, scan_run_id, taken_at, products_found, archive_bytes, files_bytes, categories_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    randomUUID(), scanRunId, takenAt, productsFound, archiveBytes, filesBytes,
    JSON.stringify(categories || {})
  );
  return true;
}

// On the first metrics request after upgrading, seed one snapshot with the
// current totals so the size trend starts from a real point instead of empty.
function ensureBaselineSnapshot(db, aggregates, takenAt) {
  const existing = db.prepare('SELECT COUNT(*) AS n FROM library_snapshots').get().n;
  if (existing > 0 || aggregates.totals.products === 0) return;
  const categories = {};
  for (const category of aggregates.categories) {
    categories[category.name] = {
      products: category.products, archiveBytes: category.archiveBytes, filesBytes: category.filesBytes
    };
  }
  recordLibrarySnapshot(db, {
    takenAt,
    productsFound: aggregates.totals.products,
    archiveBytes: aggregates.totals.archiveBytes,
    filesBytes: aggregates.totals.filesBytes,
    categories
  });
}

function monthlyGrowth(db, monthKeys) {
  const wanted = new Set(monthKeys);
  const added = new Map();
  const removed = new Map();

  // filesBytes for added/removed uses each product's catalogued file sizes as
  // last scanned; it is the size when it was added/removed, to scan accuracy.
  const addedRows = db.prepare(`
    SELECT substr(created_at, 1, 7) AS month, files_json FROM products
  `).all();
  for (const row of addedRows) {
    if (!wanted.has(row.month)) continue;
    const entry = added.get(row.month) || { added: 0, addedFilesBytes: 0 };
    entry.added += 1;
    entry.addedFilesBytes += filesBytesOf(row);
    added.set(row.month, entry);
  }

  const removedRows = db.prepare(`
    SELECT substr(removal_scan.completed_at, 1, 7) AS month, products.files_json
    FROM products
    JOIN scan_runs AS last_seen ON last_seen.id = products.last_seen_scan_id
    JOIN scan_runs AS removal_scan ON removal_scan.id = (
      SELECT id FROM scan_runs
      WHERE status = 'succeeded' AND completed_at > last_seen.completed_at
      ORDER BY completed_at ASC, rowid ASC
      LIMIT 1
    )
    WHERE products.active = 0
  `).all();
  for (const row of removedRows) {
    if (!wanted.has(row.month)) continue;
    const entry = removed.get(row.month) || { removed: 0, removedFilesBytes: 0 };
    entry.removed += 1;
    entry.removedFilesBytes += filesBytesOf(row);
    removed.set(row.month, entry);
  }

  return monthKeys.map((month) => {
    const addedEntry = added.get(month) || { added: 0, addedFilesBytes: 0 };
    const removedEntry = removed.get(month) || { removed: 0, removedFilesBytes: 0 };
    return {
      month,
      added: addedEntry.added,
      addedFilesBytes: addedEntry.addedFilesBytes,
      removed: removedEntry.removed,
      removedFilesBytes: removedEntry.removedFilesBytes,
      net: addedEntry.added - removedEntry.removed,
      activeProducts: null
    };
  });
}

function monthlyActiveCounts(db, months) {
  const scans = db.prepare(`
    SELECT substr(completed_at, 1, 7) AS month, products_found
    FROM scan_runs
    WHERE status = 'succeeded' AND completed_at IS NOT NULL
    ORDER BY completed_at ASC, rowid ASC
  `).all();
  let index = 0;
  let current = null;
  for (const entry of months) {
    while (index < scans.length && scans[index].month <= entry.month) {
      current = scans[index].products_found;
      index += 1;
    }
    entry.activeProducts = current;
  }
}

export function getLibraryMetrics(db = getDatabase(), now = new Date()) {
  const aggregates = aggregateActiveProducts(db);
  ensureBaselineSnapshot(db, aggregates, now.toISOString());

  const inactiveProducts = db.prepare('SELECT COUNT(*) AS n FROM products WHERE active = 0').get().n;
  const lastScan = db.prepare(`
    SELECT completed_at, products_found FROM scan_runs
    WHERE status = 'succeeded' AND completed_at IS NOT NULL
    ORDER BY completed_at DESC, rowid DESC
    LIMIT 1
  `).get();

  const months = monthlyGrowth(db, monthWindowEnding(now));
  monthlyActiveCounts(db, months);

  const snapshots = db.prepare(`
    SELECT taken_at, products_found, archive_bytes, files_bytes, categories_json
    FROM library_snapshots
    ORDER BY taken_at ASC, rowid ASC
  `).all().map((row) => {
    let categories = {};
    try {
      const parsed = JSON.parse(row.categories_json || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) categories = parsed;
    } catch { categories = {}; }
    return {
      takenAt: row.taken_at,
      productsFound: row.products_found,
      archiveBytes: row.archive_bytes,
      filesBytes: row.files_bytes,
      categories
    };
  });

  return {
    generatedAt: now.toISOString(),
    totals: {
      ...aggregates.totals,
      inactiveProducts,
      lastScanAt: lastScan?.completed_at || null,
      lastScanProducts: lastScan?.products_found ?? null
    },
    categories: aggregates.categories,
    developers: aggregates.developers.slice(0, 10),
    developerCount: aggregates.developers.length,
    largestProducts: aggregates.largestProducts,
    growth: {
      months,
      thisMonth: months[months.length - 1]
    },
    snapshots
  };
}
