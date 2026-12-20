import { FolderImageValidationError, getFolderImageRow, normalizeFolderPath } from '#lib/server/folder-images.js';
import { getDataDirectory, getDatabase } from '#lib/server/database.js';
import { readStoredImage } from '#lib/server/images.js';

export async function GET({ url }) {
  let folderPath;
  try {
    folderPath = normalizeFolderPath(url.searchParams.get('path'));
  } catch (error) {
    if (error instanceof FolderImageValidationError) return new Response('Image not found.', { status: 404 });
    throw error;
  }

  const row = getFolderImageRow(getDatabase(), folderPath);
  if (!row) return new Response('Image not found.', { status: 404 });

  const image = await readStoredImage(getDataDirectory(), row.image_path);
  if (!image) return new Response('Image not found.', { status: 404 });

  return new Response(image, {
    headers: {
      'Content-Type': 'image/jpeg',
      'Content-Length': String(image.length),
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline; filename="folder.jpg"'
    }
  });
}
