import { getDataDirectory, getDatabase } from '#lib/server/database.js';
import { readStoredImage } from '#lib/server/images.js';

export async function GET({ params }) {
  const row = getDatabase().prepare('SELECT image_path FROM products WHERE id = ? AND active = 1').get(params.id);
  if (!row?.image_path) return new Response('Image not found.', { status: 404 });

  const image = await readStoredImage(getDataDirectory(), row.image_path);
  if (!image) return new Response('Image not found.', { status: 404 });
  return new Response(image, {
    headers: {
      'Content-Type': 'image/jpeg',
      'Content-Length': String(image.length),
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline; filename="product.jpg"'
    }
  });
}
