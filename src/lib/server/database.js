import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { parseUkDateToIso } from '../version-check.js';

export const DEFAULT_TAGS = [
  'Guitar', 'Bass', 'Drums', 'Drum Library', 'Piano', 'Synth', 'E.Piano', 'Organs',
  'Orchestral', 'Strings', 'DAW', 'Audio editor', 'Utility', 'Vocal', 'EQ', 'Compressor',
  'Plugin bundle', 'Reverb', 'Delay', 'Modulation', 'Samples', 'Kontakt'
];

// Shared by the schema and the rebuild migrations below, so new and upgraded databases match.
// usage='attachment' rows are downloadable guides; usage='inline' rows are screenshots the
// installation instructions show in place (JPG or PNG only).
function supportFilesTableSql(tableName) {
  return `CREATE TABLE IF NOT EXISTS ${tableName} (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    sequence INTEGER NOT NULL,
    usage TEXT NOT NULL DEFAULT 'attachment' CHECK (usage IN ('attachment', 'inline')),
    extension TEXT NOT NULL CHECK (extension IN ('pdf', 'txt', 'jpg', 'png')),
    mime_type TEXT NOT NULL,
    stored_path TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (product_id, sequence)
  )`;
}

function notificationsTableSql(tableName) {
  return `CREATE TABLE IF NOT EXISTS ${tableName} (
    id TEXT PRIMARY KEY,
    recipient_email TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('ticket_created', 'ticket_updated', 'ticket_response', 'announcement', 'general', 'wish_added', 'wish_available', 'wish_declined')),
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    ticket_id TEXT REFERENCES tickets(id) ON DELETE SET NULL,
    product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
    wish_id TEXT REFERENCES wishes(id) ON DELETE SET NULL,
    created_by TEXT NOT NULL DEFAULT '',
    read_at TEXT,
    created_at TEXT NOT NULL
  )`;
}

// Rebuilds an older notifications table to add the wish list kinds and link. Nothing references it.
function allowWishNotifications(db) {
  if (db.pragma('table_info(notifications)').some((column) => column.name === 'wish_id')) return;
  const columns = 'id, recipient_email, kind, title, body, ticket_id, product_id, created_by, read_at, created_at';
  db.transaction(() => {
    db.exec(`
      ${notificationsTableSql('notifications_rebuild')};
      INSERT INTO notifications_rebuild (${columns}) SELECT ${columns} FROM notifications ORDER BY rowid;
      DROP TABLE notifications;
      ALTER TABLE notifications_rebuild RENAME TO notifications;
    `);
  })();
}

const schema = `
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS developers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    website TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS release_groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    relative_path TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    category_path_json TEXT NOT NULL DEFAULT '[]',
    files_json TEXT NOT NULL DEFAULT '[]',
    archive_size_bytes INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    last_seen_scan_id TEXT,
    metadata_reassigned_to TEXT REFERENCES products(id) ON DELETE SET NULL,
    description TEXT NOT NULL DEFAULT '',
    instructions TEXT NOT NULL DEFAULT '',
    -- Version date: ISO YYYY-MM-DD calendar date ('' when unset), displayed as dd/mm/yyyy.
    software_date TEXT NOT NULL DEFAULT '',
    developer_id TEXT REFERENCES developers(id) ON DELETE SET NULL,
    developer_name TEXT NOT NULL DEFAULT '',
    developer_website TEXT NOT NULL DEFAULT '',
    product_website TEXT NOT NULL DEFAULT '',
    release_group_id TEXT REFERENCES release_groups(id) ON DELETE SET NULL,
    release_group_name TEXT NOT NULL DEFAULT '',
    current_value_gbp REAL,
    image_path TEXT NOT NULL DEFAULT '',
    related_urls_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS products_active_name_idx ON products(active, name COLLATE NOCASE);
  CREATE INDEX IF NOT EXISTS products_last_seen_idx ON products(last_seen_scan_id);

  CREATE TABLE IF NOT EXISTS scan_runs (
    id TEXT PRIMARY KEY,
    started_at TEXT NOT NULL,
    completed_at TEXT,
    status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed')),
    products_found INTEGER NOT NULL DEFAULT 0,
    error_message TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS folder_images (
    folder_path TEXT PRIMARY KEY,
    image_path TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  ${supportFilesTableSql('product_support_files')};

  CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS product_tags (
    product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (product_id, tag_id)
  );

  CREATE INDEX IF NOT EXISTS product_tags_tag_idx ON product_tags(tag_id);

  CREATE TABLE IF NOT EXISTS personal_accounts (
    email TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS personal_product_status (
    email TEXT NOT NULL REFERENCES personal_accounts(email) ON DELETE CASCADE,
    product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('interested', 'installed')),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (email, product_id)
  );

  CREATE TABLE IF NOT EXISTS product_ratings (
    email TEXT NOT NULL REFERENCES personal_accounts(email) ON DELETE CASCADE,
    product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (email, product_id)
  );

  CREATE INDEX IF NOT EXISTS product_ratings_product_idx ON product_ratings(product_id);

  CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL
  );

  INSERT OR IGNORE INTO schema_migrations(version, applied_at)
  VALUES (1, datetime('now'));
`;

// SQLite cannot alter a CHECK constraint, so databases created before JPG install files were
// allowed get the table rebuilt, following SQLite's documented table-change procedure.
function allowJpgSupportFiles(db) {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'product_support_files'").get();
  if (table.sql.includes("'jpg'")) return;
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      db.exec(`
        ${supportFilesTableSql('product_support_files_rebuild')};
        INSERT INTO product_support_files_rebuild (id, product_id, sequence, extension, mime_type, stored_path, size_bytes, created_at)
          SELECT id, product_id, sequence, extension, mime_type, stored_path, size_bytes, created_at FROM product_support_files;
        DROP TABLE product_support_files;
        ALTER TABLE product_support_files_rebuild RENAME TO product_support_files;
      `);
    })();
  } finally {
    db.pragma('foreign_keys = ON');
  }
}

// SQLite cannot alter a CHECK constraint, so databases created before inline
// instruction screenshots get the table rebuilt to allow PNG files and the usage
// column. Existing rows stay downloadable attachments.
function allowInlineInstructionImages(db) {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'product_support_files'").get();
  if (table.sql.includes("'png'") && table.sql.includes('usage')) return;
  const existing = new Set(db.pragma('table_info(product_support_files)').map((column) => column.name));
  const usageSelect = existing.has('usage') ? 'usage' : "'attachment'";
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      db.exec(`
        ${supportFilesTableSql('product_support_files_rebuild')};
        INSERT INTO product_support_files_rebuild
          (id, product_id, sequence, usage, extension, mime_type, stored_path, size_bytes, created_at)
          SELECT id, product_id, sequence, ${usageSelect}, extension, mime_type, stored_path, size_bytes, created_at
          FROM product_support_files;
        DROP TABLE product_support_files;
        ALTER TABLE product_support_files_rebuild RENAME TO product_support_files;
      `);
    })();
  } finally {
    db.pragma('foreign_keys = ON');
  }
}

export function openDatabase(filename) {
  if (filename !== ':memory:') {
    mkdirSync(path.dirname(path.resolve(filename)), { recursive: true });
  }
  const db = new Database(filename);
  db.pragma('journal_mode = WAL');
  db.exec(schema);
  const productColumns = new Set(db.pragma('table_info(products)').map((column) => column.name));
  if (!productColumns.has('metadata_reassigned_to')) {
    db.exec('ALTER TABLE products ADD COLUMN metadata_reassigned_to TEXT REFERENCES products(id) ON DELETE SET NULL');
  }
  if (!productColumns.has('product_website')) {
    db.exec("ALTER TABLE products ADD COLUMN product_website TEXT NOT NULL DEFAULT ''");
  }
  if (!productColumns.has('release_group_id')) {
    db.exec('ALTER TABLE products ADD COLUMN release_group_id TEXT REFERENCES release_groups(id) ON DELETE SET NULL');
  }
  if (!productColumns.has('release_group_name')) {
    db.exec("ALTER TABLE products ADD COLUMN release_group_name TEXT NOT NULL DEFAULT ''");
  }
  if (!productColumns.has('current_value_gbp')) {
    db.exec('ALTER TABLE products ADD COLUMN current_value_gbp REAL');
  }
  if (!productColumns.has('tested_install')) {
    db.exec('ALTER TABLE products ADD COLUMN tested_install INTEGER NOT NULL DEFAULT 0 CHECK (tested_install IN (0, 1))');
  }
  if (!productColumns.has('version_checked_on')) {
    db.exec("ALTER TABLE products ADD COLUMN version_checked_on TEXT NOT NULL DEFAULT ''");
  }
  if (!productColumns.has('software_date')) {
    db.exec("ALTER TABLE products ADD COLUMN software_date TEXT NOT NULL DEFAULT ''");
  }
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (2, ?)').run(new Date().toISOString());
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (3, ?)').run(new Date().toISOString());
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (4, ?)').run(new Date().toISOString());
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (5, ?)').run(new Date().toISOString());
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (6, ?)').run(new Date().toISOString());
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (7, ?)').run(new Date().toISOString());
  const tagsMigration = db.prepare('SELECT version FROM schema_migrations WHERE version = 8').get();
  if (!tagsMigration) {
    const now = new Date().toISOString();
    const insertTag = db.prepare('INSERT OR IGNORE INTO tags (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)');
    const seedTags = db.transaction(() => {
      for (const name of DEFAULT_TAGS) insertTag.run(randomUUID(), name, now, now);
      db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (8, ?)').run(now);
    });
    seedTags();
  }
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (9, ?)').run(new Date().toISOString());
  const auditColumns = new Set(db.pragma('table_info(products)').map((column) => column.name));
  if (!auditColumns.has('audit_ignored')) db.exec('ALTER TABLE products ADD COLUMN audit_ignored INTEGER NOT NULL DEFAULT 0 CHECK (audit_ignored IN (0, 1))');
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (10, ?)').run(new Date().toISOString());
  db.exec(`
    CREATE TABLE IF NOT EXISTS product_downloads (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      started_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS product_downloads_product_user_time_idx ON product_downloads(product_id, email, started_at);
  `);
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (11, ?)').run(new Date().toISOString());
  db.exec(`
    CREATE TABLE IF NOT EXISTS tickets (
      id TEXT PRIMARY KEY,
      ticket_number INTEGER NOT NULL UNIQUE,
      product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
      product_name TEXT NOT NULL,
      release_group_snapshot TEXT NOT NULL DEFAULT '',
      reporter_email TEXT NOT NULL,
      reporter_role TEXT NOT NULL CHECK (reporter_role IN ('admin', 'user')),
      operating_system TEXT NOT NULL CHECK (operating_system IN ('win', 'mac', 'linux')),
      r2r_tools_installed TEXT CHECK (r2r_tools_installed IN ('yes', 'no', 'unsure') OR r2r_tools_installed IS NULL),
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
      admin_response TEXT NOT NULL DEFAULT '',
      admin_responded_by TEXT NOT NULL DEFAULT '',
      admin_responded_at TEXT,
      resolved_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS tickets_product_reporter_idx ON tickets(product_id, reporter_email, status);
    CREATE INDEX IF NOT EXISTS tickets_status_updated_idx ON tickets(status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS tickets_reporter_idx ON tickets(reporter_email, updated_at DESC);

    CREATE TABLE IF NOT EXISTS ticket_attachments (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
      original_name TEXT NOT NULL,
      stored_path TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ticket_attachments_ticket_idx ON ticket_attachments(ticket_id);

    CREATE TABLE IF NOT EXISTS wishes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      developer TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      requester_email TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'wanted' CHECK (status IN ('wanted', 'available', 'declined')),
      admin_note TEXT NOT NULL DEFAULT '',
      available_product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS wish_interest (
      wish_id TEXT NOT NULL REFERENCES wishes(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (wish_id, email)
    );

    ${notificationsTableSql('notifications')};
  `);
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (12, ?)').run(new Date().toISOString());
  allowJpgSupportFiles(db);
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (13, ?)').run(new Date().toISOString());
  allowWishNotifications(db);
  db.exec(`
    CREATE INDEX IF NOT EXISTS notifications_recipient_idx ON notifications(recipient_email, read_at, created_at DESC);
    CREATE INDEX IF NOT EXISTS notifications_ticket_idx ON notifications(ticket_id);
  `);
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (14, ?)').run(new Date().toISOString());
  // Version date became a real date field (migration 15). Older databases typed it
  // by hand as dd/mm/yyyy; convert those rows (and dd.mm.yyyy) to ISO YYYY-MM-DD so
  // the value binds to a date input and sorts chronologically. Blank stays blank and
  // anything unrecognisable is left untouched — the metadata audit flags it as a
  // missing/invalid Version date instead of silently discarding it. Idempotent, so
  // it is safe to run on every startup (a no-op once every row is ISO or blank).
  normalizeStoredVersionDates(db);
  db.exec('CREATE INDEX IF NOT EXISTS products_software_date_idx ON products(software_date)');
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (15, ?)').run(new Date().toISOString());
  // One row per successful scan recording the library's size at that moment,
  // so the metrics page can chart size over time from now on. categories_json
  // holds the same totals grouped by top-level category (reserved for a
  // per-category trend). The scan_run_id is NULL only for the baseline row
  // seeded by the first metrics request after upgrading.
  db.exec(`
    CREATE TABLE IF NOT EXISTS library_snapshots (
      id TEXT PRIMARY KEY,
      scan_run_id TEXT UNIQUE REFERENCES scan_runs(id) ON DELETE CASCADE,
      taken_at TEXT NOT NULL,
      products_found INTEGER NOT NULL DEFAULT 0,
      archive_bytes INTEGER NOT NULL DEFAULT 0,
      files_bytes INTEGER NOT NULL DEFAULT 0,
      categories_json TEXT NOT NULL DEFAULT '{}'
    );
    CREATE INDEX IF NOT EXISTS library_snapshots_taken_idx ON library_snapshots(taken_at);
  `);
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (16, ?)').run(new Date().toISOString());
  // Per-user star ratings (migration 17): one row per provisioned account and
  // product, 1-5 stars. Community averages are computed from these rows, so a
  // product rated only by you already averages to your own rating.
  db.exec(`
    CREATE TABLE IF NOT EXISTS product_ratings (
      email TEXT NOT NULL REFERENCES personal_accounts(email) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      updated_at TEXT NOT NULL,
      PRIMARY KEY (email, product_id)
    );
    CREATE INDEX IF NOT EXISTS product_ratings_product_idx ON product_ratings(product_id);
  `);
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (17, ?)').run(new Date().toISOString());
  // Installation instructions (migration 18): screenshots can be shown inside the
  // written steps. They live beside the download attachments in the same table
  // and folder, so backups and unmatched-metadata reassignment already carry them.
  allowInlineInstructionImages(db);
  db.exec('CREATE INDEX IF NOT EXISTS product_support_files_usage_idx ON product_support_files(usage)');
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (18, ?)').run(new Date().toISOString());
  // Recently added (migration 19): the library visits of each signed-in account.
  // previous_visit_at is the visit before the current one; it decides which
  // products count as new. Emails are kept as the access identity, with no
  // account row required, so admins and users alike are covered.
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_visits (
      email TEXT PRIMARY KEY,
      previous_visit_at TEXT,
      last_visit_at TEXT NOT NULL
    );
  `);
  db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (19, ?)').run(new Date().toISOString());
  return db;
}

function normalizeStoredVersionDates(db) {
  const rows = db.prepare("SELECT id, software_date FROM products WHERE software_date <> ''").all();
  const update = db.prepare('UPDATE products SET software_date = ? WHERE id = ?');
  db.transaction(() => {
    for (const row of rows) {
      const isoDate = parseUkDateToIso(row.software_date);
      if (isoDate && isoDate !== row.software_date) update.run(isoDate, row.id);
    }
  })();
}

let singleton;

export function getDataDirectory() {
  const configuredDirectory = (process.env.SOUNDVAULT_DATA_DIR || 'data').trim() || 'data';
  return path.resolve(configuredDirectory);
}

export function getDatabase() {
  if (!singleton) {
    const configuredPath = (process.env.SOUNDVAULT_DB_PATH || '').trim();
    const filename = configuredPath || path.join(getDataDirectory(), 'soundvault.sqlite');
    singleton = openDatabase(filename);
  }
  return singleton;
}

export function closeDatabaseForTests() {
  singleton?.close();
  singleton = undefined;
}
