import { randomUUID } from 'node:crypto';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { recordLibrarySnapshot } from './metrics.js';

const archiveFilePattern = /\.(?:rar|zip|r\d{2,}|z\d{2,})$/i;
const activeScans = new WeakSet();

export function isArchiveFile(filename) {
  return archiveFilePattern.test(filename);
}

function toPosix(value) {
  return value.split(path.sep).join('/');
}

async function readDirectoryTree(absolutePath, relativePath = '', excludedPaths = new Set()) {
  const entries = await readdir(absolutePath, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

  const files = [];
  const directories = [];

  for (const entry of entries) {
    // Hidden OS metadata and symlinks are not part of the catalogue inventory.
    if (entry.name.startsWith('.')) continue;
    const entryAbsolutePath = path.join(absolutePath, entry.name);
    // Excluded folders (for example the backup folder inside the library) are never catalogued.
    if (excludedPaths.has(path.resolve(entryAbsolutePath))) continue;
    const entryRelativePath = relativePath ? path.join(relativePath, entry.name) : entry.name;

    if (entry.isDirectory()) {
      directories.push(await readDirectoryTree(entryAbsolutePath, entryRelativePath, excludedPaths));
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

function groupArchiveFiles(files) {
  const groups = new Map();
  for (const file of files) {
    let type;
    let stem;
    let matches;
    if ((matches = file.name.match(/^(.*)\.part\d+\.rar$/i))) {
      type = 'rar';
      stem = matches[1];
    } else if ((matches = file.name.match(/^(.*)\.r\d{2,}$/i))) {
      type = 'rar';
      stem = matches[1];
    } else if ((matches = file.name.match(/^(.*)\.rar$/i))) {
      type = 'rar';
      stem = matches[1];
    } else if ((matches = file.name.match(/^(.*)\.zip$/i))) {
      type = 'zip';
      stem = matches[1];
    } else {
      continue;
    }

    const key = `${type}:${stem.toLowerCase()}`;
    if (!groups.has(key)) groups.set(key, { key, type, name: stem, files: [] });
    groups.get(key).files.push(file);
  }
  return [...groups.values()];
}

function productFromFiles({ relativePath, displayName, files, isFolder = false, fileBaseDirectory, categoryPath: categoryPathOverride }) {
  const normalizedPath = toPosix(relativePath);
  const baseDirectory = fileBaseDirectory ?? (isFolder ? normalizedPath : path.posix.dirname(normalizedPath));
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
    categoryPath: categoryPathOverride || categorySegments(normalizedPath),
    files: fileList,
    archiveSizeBytes: files.reduce((total, file) => total + (isArchiveFile(file.name) ? file.sizeBytes : 0), 0)
  };
}

function productFromLooseFile(file) {
  const extension = path.posix.extname(file.name);
  const displayName = extension ? file.name.slice(0, -extension.length) : file.name;
  return productFromFiles({
    relativePath: file.rootRelativePath,
    displayName,
    files: [file]
  });
}

function productsFromArchiveGroups(directory, groups) {
  const categoryPath = directory.relativePath.split('/').filter(Boolean);
  return groups.map((group) => {
    const marker = `@archive-group-${group.type}-${encodeURIComponent(group.name.toLowerCase())}`;
    const relativePath = directory.relativePath ? path.posix.join(directory.relativePath, marker) : marker;
    return productFromFiles({
      relativePath,
      displayName: group.name,
      files: group.files,
      fileBaseDirectory: directory.relativePath || '.',
      categoryPath
    });
  });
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
    const archiveGroups = groupArchiveFiles(directFiles);
    const isLeafProduct = !isRoot && boundaryRule === 'leaf' && directFiles.length > 0 && !hasChildren;
    const containsArchive = directFiles.some((file) => isArchiveFile(file.name));
    const isArchiveFolderProduct = !isRoot && boundaryRule === 'archive-folder' && containsArchive;

    if (isIrProduct) {
      products.push(productFromFiles({
        relativePath: directory.relativePath,
        displayName: directory.name,
        files: irProductFiles,
        isFolder: true
      }));
      return;
    }

    if (archiveGroups.length > 1) {
      // Multiple distinct archive sets are separate products. Unrelated loose files in this
      // multi-product folder are omitted so they can be organized separately on Unraid.
      products.push(...productsFromArchiveGroups(directory, archiveGroups));
    } else if (isLeafProduct || isArchiveFolderProduct) {
      products.push(productFromFiles({
        relativePath: directory.relativePath,
        displayName: directory.name,
        files: directFiles,
        isFolder: true
      }));
    } else if (archiveGroups.length === 1) {
      // Loose multipart sets at the library root remain a single product. Keep a lone root
      // archive on its real relative path so existing metadata identities remain stable.
      const group = archiveGroups[0];
      if (isRoot && group.files.length === 1 && directFiles.length === 1) {
        products.push(productFromLooseFile(group.files[0]));
      } else {
        products.push(...productsFromArchiveGroups(directory, archiveGroups));
        const groupedFiles = new Set(group.files);
        products.push(...directFiles.filter((file) => !groupedFiles.has(file)).map(productFromLooseFile));
      }
    } else {
      // Loose files that do not belong to a product folder remain individual products.
      products.push(...directFiles.map(productFromLooseFile));
    }

    for (const child of directory.directories) visit(child);
  }

  visit(tree, true);
  return products;
}

export async function discoverProducts(libraryRoot, boundaryRule = 'leaf', { excludePaths = [] } = {}) {
  if (!['leaf', 'archive-folder'].includes(boundaryRule)) {
    throw new Error('Unsupported product boundary rule.');
  }

  const root = path.resolve(libraryRoot);
  const rootStats = await stat(root);
  if (!rootStats.isDirectory()) throw new Error('Library root must be a directory.');

  const excludedPaths = new Set(excludePaths.map((item) => path.resolve(item)));
  const tree = await readDirectoryTree(root, '', excludedPaths);
  return collectProducts(tree, boundaryRule);
}

export async function scanLibrary({ db, libraryRoot, boundaryRule = (process.env.SOUNDVAULT_PRODUCT_BOUNDARY || 'leaf').trim() || 'leaf', excludePaths = [] }) {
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
    const products = await discoverProducts(libraryRoot, boundaryRule, { excludePaths });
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
      // Record the library's size at this scan for the metrics trend.
      const categories = {};
      let archiveBytes = 0;
      let filesBytes = 0;
      for (const product of products) {
        const productFilesBytes = product.files.reduce((total, file) => total + (Number(file.sizeBytes) || 0), 0);
        archiveBytes += product.archiveSizeBytes;
        filesBytes += productFilesBytes;
        const category = product.categoryPath[0] || 'Uncategorized';
        const totals = categories[category] || { products: 0, archiveBytes: 0, filesBytes: 0 };
        totals.products += 1;
        totals.archiveBytes += product.archiveSizeBytes;
        totals.filesBytes += productFilesBytes;
        categories[category] = totals;
      }
      recordLibrarySnapshot(db, {
        scanRunId: scanId,
        takenAt: completedAt,
        productsFound: products.length,
        archiveBytes,
        filesBytes,
        categories
      });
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
