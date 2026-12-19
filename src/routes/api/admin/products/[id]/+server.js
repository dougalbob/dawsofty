import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { listProducts } from '#lib/server/catalog.js';
import { getDataDirectory, getDatabase } from '#lib/server/database.js';
import { ImageValidationError, MAX_PRODUCT_IMAGE_BYTES, removeStoredImage, storeJpegImage } from '#lib/server/images.js';
import { ensureDeveloper, ensureReleaseGroup, MetadataValidationError, normalizeProductMetadata } from '#lib/server/product-metadata.js';

const MAX_REQUEST_BYTES = MAX_PRODUCT_IMAGE_BYTES + 256 * 1024;

async function readFormDataWithLimit(request) {
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BYTES) {
    const error = new Error('The uploaded request is too large.');
    error.status = 413;
    throw error;
  }

  const reader = request.body?.getReader();
  if (!reader) throw new Error('A multipart form is required.');
  const chunks = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_REQUEST_BYTES) {
      await reader.cancel();
      const error = new Error('The uploaded request is too large.');
      error.status = 413;
      throw error;
    }
    chunks.push(Buffer.from(value));
  }

  const body = Buffer.concat(chunks, totalBytes);
  const headers = new Headers(request.headers);
  headers.delete('content-length');
  headers.delete('transfer-encoding');
  return new Request(request.url, {
    method: request.method,
    headers,
    body
  }).formData();
}

export async function PUT({ params, request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const db = getDatabase();
  const existing = db.prepare('SELECT id, image_path FROM products WHERE id = ? AND active = 1').get(params.id);
  if (!existing) return json({ error: 'Active product not found.' }, { status: 404 });

  let newImagePath = '';
  let databaseCommitted = false;
  try {
    const form = await readFormDataWithLimit(request);
    const metadataValue = form.get('metadata');
    if (typeof metadataValue !== 'string') return json({ error: 'Product metadata is required.' }, { status: 400 });

    let parsedMetadata;
    try {
      parsedMetadata = JSON.parse(metadataValue);
    } catch {
      return json({ error: 'Product metadata must be valid JSON.' }, { status: 400 });
    }
    const metadata = normalizeProductMetadata(parsedMetadata);
    const imageFile = form.get('image');
    const hasImage = imageFile && typeof imageFile.arrayBuffer === 'function';
    if (metadata.imageAction === 'replace' && !hasImage) {
      return json({ error: 'Choose a JPG image to replace the current image.' }, { status: 400 });
    }
    if (hasImage && metadata.imageAction !== 'replace') {
      return json({ error: 'Set the image action to replace when uploading a file.' }, { status: 400 });
    }
    if (hasImage && imageFile.type !== 'image/jpeg') {
      return json({ error: 'Only JPG images are accepted.' }, { status: 400 });
    }

    if (hasImage) {
      if (imageFile.size > MAX_PRODUCT_IMAGE_BYTES) {
        return json({ error: 'Product images must be 10 MB or smaller.' }, { status: 413 });
      }
      const bytes = Buffer.from(await imageFile.arrayBuffer());
      newImagePath = await storeJpegImage(getDataDirectory(), existing.id, bytes);
    }

    const nextImagePath = metadata.imageAction === 'remove'
      ? ''
      : metadata.imageAction === 'replace'
        ? newImagePath
        : existing.image_path;
    const now = new Date().toISOString();
    const save = db.transaction(() => {
      const developerId = ensureDeveloper(db, metadata.developerName, metadata.developerWebsite);
      const releaseGroupId = ensureReleaseGroup(db, metadata.releaseGroupName);
      db.prepare(`
        UPDATE products
        SET description = ?, instructions = ?, software_date = ?, developer_id = ?,
            developer_name = ?, developer_website = ?, product_website = ?, release_group_id = ?, release_group_name = ?,
            current_value_gbp = ?, related_urls_json = ?, image_path = ?, updated_at = ?
        WHERE id = ? AND active = 1
      `).run(
        metadata.description,
        metadata.instructions,
        metadata.softwareDate,
        developerId,
        metadata.developerName,
        metadata.developerWebsite,
        metadata.productWebsite,
        releaseGroupId,
        metadata.releaseGroupName,
        metadata.currentValueGbp,
        JSON.stringify(metadata.relatedUrls),
        nextImagePath,
        now,
        existing.id
      );
    });
    save();
    databaseCommitted = true;

    if (existing.image_path && existing.image_path !== nextImagePath) {
      await removeStoredImage(getDataDirectory(), existing.image_path).catch(() => {});
    }
    const product = listProducts(db).find((item) => item.id === existing.id);
    return json({ product });
  } catch (error) {
    if (newImagePath && !databaseCommitted) await removeStoredImage(getDataDirectory(), newImagePath).catch(() => {});
    if (error instanceof MetadataValidationError || error instanceof ImageValidationError) {
      return json({ error: error.message }, { status: error.status });
    }
    if (error?.status === 413) return json({ error: error.message }, { status: 413 });
    return json({ error: 'Could not save product metadata.' }, { status: 500 });
  }
}
