import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { getDataDirectory, getDatabase } from '#lib/server/database.js';
import {
  deleteFolderImage,
  FolderImageValidationError,
  folderExists,
  normalizeFolderPath,
  saveFolderImage
} from '#lib/server/folder-images.js';
import { isJpegBuffer, MAX_PRODUCT_IMAGE_BYTES } from '#lib/server/images.js';
import { readFormDataWithLimit } from '#lib/server/uploads.js';

const MAX_REQUEST_BYTES = MAX_PRODUCT_IMAGE_BYTES + 256 * 1024;

export async function PUT({ request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  try {
    const form = await readFormDataWithLimit(request, MAX_REQUEST_BYTES);
    const imageAction = form.get('imageAction');
    if (!['replace', 'remove'].includes(imageAction)) {
      return json({ error: 'Image action must be replace or remove.' }, { status: 400 });
    }

    let folderPath;
    try {
      folderPath = normalizeFolderPath(form.get('folderPath'));
    } catch (error) {
      if (error instanceof FolderImageValidationError) return json({ error: error.message }, { status: 400 });
      throw error;
    }

    const db = getDatabase();
    if (!folderExists(db, folderPath)) {
      return json({ error: 'Folder not found in the catalogue.' }, { status: 404 });
    }

    if (imageAction === 'remove') {
      await deleteFolderImage(db, getDataDirectory(), folderPath);
      return json({ folderImage: null });
    }

    const imageFile = form.get('image');
    if (!imageFile || typeof imageFile.arrayBuffer !== 'function') {
      return json({ error: 'Choose a JPG image to upload.' }, { status: 400 });
    }
    if (imageFile.type !== 'image/jpeg') {
      return json({ error: 'Only JPG images are accepted.' }, { status: 400 });
    }
    if (imageFile.size > MAX_PRODUCT_IMAGE_BYTES) {
      return json({ error: 'Folder images must be 10 MB or smaller.' }, { status: 413 });
    }
    const bytes = Buffer.from(await imageFile.arrayBuffer());
    if (!isJpegBuffer(bytes)) {
      return json({ error: 'The uploaded file is not a valid JPEG image.' }, { status: 400 });
    }

    const folderImage = await saveFolderImage(db, getDataDirectory(), folderPath, bytes);
    return json({ folderImage });
  } catch (error) {
    if (error?.status === 413) return json({ error: error.message }, { status: 413 });
    return json({ error: 'Could not save the folder image.' }, { status: 500 });
  }
}
