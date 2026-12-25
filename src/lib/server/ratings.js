import { getDatabase } from './database.js';
import { provisionedEmails } from './personal-status.js';

// The signed-in account's own star ratings, keyed by product id. Shares the
// personal-tracking provisioning gate: accounts the admin has enabled can rate,
// everyone else just sees the community average.
export function getMyRatings(email, db = getDatabase()) {
  if (!email || !provisionedEmails(db).has(email)) return {};
  return Object.fromEntries(
    db.prepare('SELECT product_id, rating FROM product_ratings WHERE email = ?')
      .all(email)
      .map((row) => [row.product_id, row.rating])
  );
}

// Community averages across every provisioned account's ratings. Averages are
// rounded to one decimal place for display; the card rounds again to the
// nearest whole star and the tooltip shows this exact value.
export function getRatingSummaries(db = getDatabase()) {
  const rows = db.prepare(`
    SELECT product_id, AVG(rating) AS average, COUNT(*) AS count
    FROM product_ratings
    GROUP BY product_id
  `).all();
  return Object.fromEntries(
    rows.map((row) => [row.product_id, { average: Math.round(row.average * 10) / 10, count: row.count }])
  );
}

// Adds myRating / ratingAverage / ratingCount to serialized products, following
// the personalStatus pattern used by the page load and /api/catalog.
export function attachRatings(products, email, db = getDatabase()) {
  const myRatings = getMyRatings(email, db);
  const summaries = getRatingSummaries(db);
  return products.map((product) => {
    const summary = summaries[product.id];
    return {
      ...product,
      myRating: myRatings[product.id] ?? null,
      ratingAverage: summary ? summary.average : null,
      ratingCount: summary ? summary.count : 0
    };
  });
}

// Fresh summary for one product after a rating change, so the PUT response can
// update the community figures on the client without a refetch.
export function getProductRatingSummary(productId, db = getDatabase()) {
  return getRatingSummaries(db)[productId] || { average: null, count: 0 };
}
