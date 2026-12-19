import { randomUUID } from 'node:crypto';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const archiveFilePattern = /\.(?:rar|zip|r\d{2,}|z\d{2,})$/i;
const activeScans = new WeakSet();

export function isArchiveFile(filename) {
  return archiveFilePattern.test(filename);
}

function toPosix(value) {
  return value.split(path.sep).join('/');
}

async function readDirectoryTree(absolutePath, relativePath = '') {
  const entries = await readdir(absolutePath, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

  const files = [];
  const directories = [];

  for (const entry of entries) {
    // Hidden OS metadata and symlinks are not part of the catalogue inventory.
    if (entry.name.startsWith('.')) continue;
    const entryAbsolutePath = path.join(absolutePath, entry.name);
    const entryRelativePath = relativePath ? path.join(relativePath, entry.name) : entry.name;

    if (entry.isDirectory()) {
      directories.push(await readDirectoryTree(entryAbsolutePath, entryRelativePath));
    } else if (entry.isFile()) {
      const fileStats = await stat(entryAbsolutePath);
      files.push({
        name: entry.name,
        rootRelativePath: toPosix(entryRelativePath),
        sizeBytes: fileStats.size
      });
    }
  }

  return { name: path.basename(absolutePath), relativePath, files, directories };
}

function categorySegments(relativePath) {
  const parent = path.posix.dirname(relativePath);
  return parent === '.' ? [] : parent.split('/').filter(Boolean);
}

function productFromFiles({ relativePath, displayName, files, isFolder = false }) {
  const normalizedPath = toPosix(relativePath);
  const baseDirectory = isFolder ? normalizedPath : path.posix.dirname(normalizedPath);
  const fileList = files.map((file) => {
    const relativeToProduct = baseDirectory === '.'
      ? file.rootRelativePath
      : path.posix.relative(baseDirectory, file.rootRelativePath);
    return {
      name: file.name,
      relativePath: relativeToProduct,
      sizeBytes: file.sizeBytes
    };
  });

  return {
    id: randomUUID(),
    relativePath: normalizedPath,
    name: displayName,
    categoryPath: categorySegments(normalizedPath),
    files: fileList,
    archiveSizeBytes: files.reduce((total, file) => total + (isArchiveFile(file.name) ? file.sizeBytes : 0), 0)
  };
}

function collectProducts(tree, boundaryRule) {
  const products = [];

  function allFiles(directory) {
    return [...directory.files, ...directory.directories.flatMap(allFiles)];
  }

  function visit(directory, isRoot = false) {
    const directFiles = directory.files;
    const hasChildren = directory.directories.length > 0;
    const segments = directory.relativePath.split('/').filter(Boolean);
    const irProductFiles = segments.length === 3 && segments[0].toLowerCase() === 'irs' ? allFiles(directory) : [];
    const isIrProduct = !isRoot && boundaryRule === 'leaf' && irProductFiles.length > 0;
    const isLeafProduct = !isRoot && boundaryRule === 'leaf' && directFiles.length > 0 && !hasChildren;
    const containsArchive = directFiles.some((file) => isArchiveFile(file.name));
    const isArchiveFolderProduct = !isRoot && boundaryRule === 'archive-folder' && containsArchive;

    if (isIrProduct || isLeafProduct || isArchiveFolderProduct) {
      products.push(productFromFiles({
        relativePath: directory.relativePath,
        displayName: directory.name,
        files: isIrProduct ? irProductFiles : directFiles,
        isFolder: true
      }));
      if (isIrProduct) return;
    } else {
      // Loose files that do not belong to a product folder remain individual products.
      for (const file of directFiles) {
        const extension = path.posix.extname(file.name);
        const displayName = extension ? file.name.slice(0, -extension.length) : file.name;
        products.push(productFromFiles({
          relativePath: file.rootRelativePath,
          displayName,
          files: [file]
        }));
      }
    }

    for (const child of directory.directories) visit(child);
  }

  visit(tree, true);
  return products;
}

export async function discoverProducts(libraryRoot, boundaryRule = 'leaf') {
  if (!['leaf', 'archive-folder'].includes(boundaryRule)) {
    throw new Error('Unsupported product boundary rule.');
  }

  const root = path.resolve(libraryRoot);
  const rootStats = await stat(root);
  if (!rootStats.isDirectory()) throw new Error('Library root must be a directory.');

  const tree = await readDirectoryTree(root);
  return collectProducts(tree, boundaryRule);
}

export async function scanLibrary({ db, libraryRoot, boundaryRule = (process.env.SOUNDVAULT_PRODUCT_BOUNDARY || 'leaf').trim() || 'leaf' }) {
  if (activeScans.has(db)) {
    const error = new Error('A library scan is already running.');
    error.code = 'SCAN_ALREADY_RUNNING';
    throw error;
  }
  activeScans.add(db);

  const scanId = randomUUID();
  const startedAt = new Date().toISOString();
  let runCreated = false;

  try {
    db.prepare(`INSERT INTO scan_runs (id, started_at, status) VALUES (?, ?, 'running')`).run(scanId, startedAt);
    runCreated = true;
    const products = await discoverProducts(libraryRoot, boundaryRule);
    const completedAt = new Date().toISOString();
    const upsertProduct = db.prepare(`
      INSERT INTO products (
        id, relative_path, name, category_path_json, files_json,
        archive_size_bytes, active, last_seen_scan_id, created_at, updated_at
      ) VALUES (
        @id, @relativePath, @name, @categoryPath, @files,
        @archiveSizeBytes, 1, @scanId, @now, @now
      )
      ON CONFLICT(relative_path) DO UPDATE SET
        name = excluded.name,
        category_path_json = excluded.category_path_json,
        files_json = excluded.files_json,
        archive_size_bytes = excluded.archive_size_bytes,
        active = 1,
        last_seen_scan_id = excluded.last_seen_scan_id,
        updated_at = excluded.updated_at
    `);

    const commitScan = db.transaction(() => {
      db.prepare('UPDATE products SET active = 0').run();
      for (const product of products) {
        upsertProduct.run({
          id: product.id,
          relativePath: product.relativePath,
          name: product.name,
          categoryPath: JSON.stringify(product.categoryPath),
          files: JSON.stringify(product.files),
          archiveSizeBytes: product.archiveSizeBytes,
          scanId,
          now: completedAt
        });
      }
      db.prepare(`
        UPDATE scan_runs
        SET status = 'succeeded', completed_at = ?, products_found = ?, error_message = ''
        WHERE id = ?
      `).run(completedAt, products.length, scanId);
    });

    commitScan();
    return { scanId, productsFound: products.length, completedAt };
  } catch (error) {
    if (runCreated) {
      db.prepare(`
        UPDATE scan_runs
        SET status = 'failed', completed_at = ?, error_message = ?
        WHERE id = ?
      `).run(new Date().toISOString(), 'Library scan failed; check the configured path and permissions.', scanId);
    }
    if (error?.code === 'SCAN_ALREADY_RUNNING') throw error;
    const safeError = new Error('Library scan failed; check the configured path and permissions.');
    safeError.code = 'SCAN_FAILED';
    throw safeError;
  } finally {
    activeScans.delete(db);
  }
}
