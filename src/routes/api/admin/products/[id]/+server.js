import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { listProducts } from '#lib/server/catalog.js';
import { getDataDirectory, getDatabase } from '#lib/server/database.js';
import { ImageValidationError, MAX_PRODUCT_IMAGE_BYTES, removeStoredImage, storeJpegImage } from '#lib/server/images.js';
import { ensureDeveloper, ensureReleaseGroup, MetadataValidationError, normalizeProductMetadata } from '#lib/server/product-metadata.js';
import { setProductTags } from '#lib/server/tags.js';
import { versionCheckProblem } from '#lib/version-check.js';
import { readFormDataWithLimit } from '#lib/server/uploads.js';

const MAX_REQUEST_BYTES = MAX_PRODUCT_IMAGE_BYTES + 256 * 1024;

export async function PUT({ params, request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const db = getDatabase();
  const existing = db.prepare('SELECT id, image_path, version_checked_on FROM products WHERE id = ? AND active = 1').get(params.id);
  if (!existing) return json({ error: 'Active product not found.' }, { status: 404 });

  let newImagePath = '';
  let databaseCommitted = false;
  try {
    const form = await readFormDataWithLimit(request, MAX_REQUEST_BYTES);
    const metadataValue = form.get('metadata');
    if (typeof metadataValue !== 'string') return json({ error: 'Product metadata is required.' }, { status: 400 });

    let parsedMetadata;
    try {
      parsedMetadata = JSON.parse(metadataValue);
    } catch {
      return json({ error: 'Product metadata must be valid JSON.' }, { status: 400 });
    }
    const metadata = normalizeProductMetadata(parsedMetadata);
    // The date rule applies only when the date is first added or changed.
    const problem = versionCheckProblem(metadata.versionCheckedOn, existing.version_checked_on);
    if (problem) return json({ error: problem }, { status: 400 });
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
      if (metadata.tags !== undefined) setProductTags(db, existing.id, metadata.tags);
      db.prepare(`
        UPDATE products
        SET description = ?, instructions = ?, software_date = ?, developer_id = ?,
            developer_name = ?, developer_website = ?, product_website = ?, release_group_id = ?, release_group_name = ?,
            current_value_gbp = ?, related_urls_json = ?, image_path = ?, tested_install = ?, version_checked_on = ?, updated_at = ?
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
        metadata.testedInstall ? 1 : 0,
        metadata.versionCheckedOn,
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
