import { getDatabase } from './database.js';
import { attachDownloadUrls } from './downloads.js';
import { listFolderImages } from './folder-images.js';
import { supportDownloadName } from './support-files.js';

export function formatArchiveSize(sizeBytes) {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = sizeBytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

export function listProducts(db = getDatabase()) {
  const rows = db.prepare(`
    SELECT
      products.*,
      COALESCE(NULLIF(developers.name, ''), products.developer_name, '') AS maker,
      COALESCE(NULLIF(developers.website, ''), products.developer_website, '') AS website,
      COALESCE(NULLIF(release_groups.name, ''), products.release_group_name, '') AS release_group
    FROM products
    LEFT JOIN developers ON developers.id = products.developer_id
    LEFT JOIN release_groups ON release_groups.id = products.release_group_id
    WHERE products.active = 1
    ORDER BY products.name COLLATE NOCASE, products.relative_path COLLATE NOCASE
  `).all();

  const supportRows = db.prepare(`
    SELECT id, product_id, sequence, usage, extension, mime_type, size_bytes
    FROM product_support_files
    ORDER BY product_id, sequence
  `).all();
  const supportByProduct = new Map();
  for (const support of supportRows) {
    if (!supportByProduct.has(support.product_id)) supportByProduct.set(support.product_id, []);
    supportByProduct.get(support.product_id).push(support);
  }

  const tagRows = db.prepare(`
    SELECT product_tags.product_id, tags.id, tags.name
    FROM product_tags
    JOIN tags ON tags.id = product_tags.tag_id
    ORDER BY tags.name COLLATE NOCASE
  `).all();
  const tagsByProduct = new Map();
  for (const tag of tagRows) {
    if (!tagsByProduct.has(tag.product_id)) tagsByProduct.set(tag.product_id, []);
    tagsByProduct.get(tag.product_id).push({ id: tag.id, name: tag.name });
  }

  const palette = ['violet', 'rust', 'blue', 'gold', 'teal', 'green', 'pink', 'cyan', 'orange', 'red', 'purple', 'slate'];
  return rows.map((row, index) => {
    const categoryPath = JSON.parse(row.category_path_json);
    const files = attachDownloadUrls(row.relative_path, JSON.parse(row.files_json));
    return {
      id: row.id,
      name: row.name,
      relativePath: row.relative_path,
      categoryPath,
      category: categoryPath[0] || 'Uncategorized',
      group: categoryPath.slice(1).join(' / ') || 'Library files',
      files,
      archiveSizeBytes: row.archive_size_bytes,
      size: formatArchiveSize(row.archive_size_bytes),
      maker: row.maker,
      website: row.website,
      productWebsite: row.product_website,
      releaseGroup: row.release_group,
      currentValueGbp: row.current_value_gbp,
      testedInstall: Boolean(row.tested_install),
      versionCheckedOn: row.version_checked_on || '',
      supportFiles: (supportByProduct.get(row.id) || [])
        .filter((support) => support.usage !== 'inline')
        .map((support) => ({
          id: support.id,
          name: supportDownloadName(row.name, support.sequence, support.extension),
          extension: support.extension,
          sizeBytes: support.size_bytes,
          url: `/api/products/${encodeURIComponent(row.id)}/support/${encodeURIComponent(support.id)}`
        })),
      // Screenshots referenced from the instructions as ![alt](img:<id>).
      instructionImages: (supportByProduct.get(row.id) || [])
        .filter((support) => support.usage === 'inline')
        .map((support) => ({
          id: support.id,
          extension: support.extension,
          mimeType: support.mime_type,
          sizeBytes: support.size_bytes,
          url: `/api/products/${encodeURIComponent(row.id)}/instructions/${encodeURIComponent(support.id)}`
        })),
      kind: files.some((file) => /\.(?:rar|zip|r\d{2,}|z\d{2,})$/i.test(file.name)) ? 'Archive' : 'Library file',
      tags: tagsByProduct.get(row.id) || [],
      color: palette[index % palette.length],
      art: '♫',
      description: row.description,
      instructions: row.instructions,
      date: row.software_date,
      version: row.software_date || '—',
      image: row.image_path ? `/api/products/${encodeURIComponent(row.id)}/image?v=${encodeURIComponent(row.updated_at)}` : '',
      links: JSON.parse(row.related_urls_json),
      active: Boolean(row.active),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  });
}

export function getFolderImageMap(db = getDatabase()) {
  return listFolderImages(db);
}

export function getScanStatus(db = getDatabase()) {
  const latest = db.prepare(`
    SELECT id, started_at, completed_at, status, products_found, error_message
    FROM scan_runs
    ORDER BY started_at DESC, rowid DESC
    LIMIT 1
  `).get();
  const successful = db.prepare(`
    SELECT completed_at FROM scan_runs
    WHERE status = 'succeeded'
    ORDER BY completed_at DESC, rowid DESC
    LIMIT 1
  `).get();

  return {
    configured: Boolean((process.env.SOUNDVAULT_LIBRARY_PATH || '').trim()),
    productBoundary: (process.env.SOUNDVAULT_PRODUCT_BOUNDARY || 'leaf').trim() || 'leaf',
    intervalHours: 24,
    lastSuccessfulAt: successful?.completed_at || null,
    latest: latest ? {
      id: latest.id,
      startedAt: latest.started_at,
      completedAt: latest.completed_at,
      status: latest.status,
      productsFound: latest.products_found,
      error: latest.error_message || null
    } : null
  };
}
