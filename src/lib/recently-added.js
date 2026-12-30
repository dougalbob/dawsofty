// "Recently added" is about when a product entered the catalogue (created_at:
// the first scan that saw it), not its software release date. A product from
// 2024 that was catalogued today counts as new today.

export const RECENTLY_ADDED_MINIMUM = 10;

function timeOf(value) {
  const time = Date.parse(value || '');
  return Number.isFinite(time) ? time : null;
}

function byNewestAddition(left, right) {
  const difference = timeOf(right.createdAt) - timeOf(left.createdAt);
  if (difference) return difference;
  return String(left.name ?? '').localeCompare(String(right.name ?? ''), 'en', { numeric: true, sensitivity: 'base' });
}

/**
 * Work out which products make up "Recently added" for someone whose previous
 * library visit was `previousVisitAt` (an ISO timestamp, or null on a first visit).
 *
 * - Everything added since that visit, newest first, when there are more than
 *   the minimum of ten (or exactly ten).
 * - Otherwise the ten most recent additions.
 * - Products without an addition date are left out.
 *
 * Modes: 'first' (no previous visit), 'quiet' (nothing new since then),
 * 'partial' (some new, fewer than the minimum), 'all' (the minimum or more new).
 */
export function summarizeRecentlyAdded(products, previousVisitAt = null) {
  const since = timeOf(previousVisitAt);
  const dated = (products || []).filter((product) => timeOf(product.createdAt) !== null).sort(byNewestAddition);
  const newCount = since === null ? 0 : dated.filter((product) => timeOf(product.createdAt) > since).length;
  const items = dated.slice(0, Math.max(RECENTLY_ADDED_MINIMUM, newCount));

  let mode = 'first';
  if (since !== null) {
    if (newCount === 0) mode = 'quiet';
    else if (newCount < RECENTLY_ADDED_MINIMUM) mode = 'partial';
    else mode = 'all';
  }
  return { items, newCount, mode };
}

/** One line of context for the Recently added heading, matching the summary's mode. */
export function recentlyAddedNote(summary) {
  const shown = summary.items.length;
  const count = summary.newCount;
  if (summary.mode === 'all') return count === 1 ? 'The one product added since your last visit.' : `All ${count} products added since your last visit.`;
  if (summary.mode === 'partial') return `${count} ${count === 1 ? 'product' : 'products'} added since your last visit, plus your ${RECENTLY_ADDED_MINIMUM} most recent additions.`;
  if (summary.mode === 'quiet') return `Nothing new since your last visit. These are the ${shown} most recent additions.`;
  return `The ${shown} most recent additions to the catalogue.`;
}

/**
 * Demo catalogue entries carry no real addition dates, so give them a stable
 * spread across recent days. Real data never goes through this.
 */
export function demoCreatedAt(index) {
  return new Date(Date.UTC(2026, 11, 20, 9) - index * 86400000).toISOString();
}
