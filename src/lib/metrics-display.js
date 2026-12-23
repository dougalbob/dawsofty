// Pure display helpers for the library metrics page, kept out of App.svelte
// so the scale maths and featured-category selection are unit-testable.

export const FEATURED_CATEGORY_NAMES = ['Drums', 'Native Instruments'];

// Width (percent) for a category bar. Linear is proportional to the largest
// category; log compresses the range so small categories stay visible next
// to dominant ones. Values are always labelled exactly in the UI, so the
// log view never hides the true size.
export function categoryBarWidthPercent(value, maxValue, scale = 'linear') {
  const bytes = Number(value) || 0;
  const max = Number(maxValue) || 0;
  if (max <= 0 || bytes <= 0) return 0;
  const percentage = scale === 'log'
    ? (Math.log10(bytes + 1) / Math.log10(max + 1)) * 100
    : (bytes / max) * 100;
  return Math.max(percentage, scale === 'log' ? 2 : 0.5);
}

// Splits categories into the two scaled bar cards at the top of the metrics
// page: "Sample libraries" holds just Drums and Native Instruments (in that
// order, when present) so they can scale independently, and "Audio software"
// holds every other category in its incoming (size-sorted) order. Totals are
// each group's catalogued bytes on disk.
export function splitLibraryCategories(categories = []) {
  const byName = new Map(categories.map((category) => [category.name, category]));
  const sampleLibraries = FEATURED_CATEGORY_NAMES
    .map((name) => byName.get(name))
    .filter(Boolean);
  const audioSoftware = categories.filter((category) => !FEATURED_CATEGORY_NAMES.includes(category.name));
  const totalBytes = (entries) => entries.reduce((total, entry) => total + (Number(entry.filesBytes) || 0), 0);
  return {
    sampleLibraries,
    audioSoftware,
    sampleFilesBytes: totalBytes(sampleLibraries),
    audioFilesBytes: totalBytes(audioSoftware)
  };
}

// Change in a category's recorded on-disk size between the first and last
// snapshots that carry per-category totals, or null when there is nothing
// to compare yet (fewer than two distinct snapshot times).
export function featuredSnapshotDelta(snapshots = [], categoryName) {
  const points = (snapshots || [])
    .filter((snapshot) => snapshot?.categories
      && snapshot.categories[categoryName]
      && Number.isFinite(Number(snapshot.categories[categoryName].filesBytes)))
    .map((snapshot) => ({
      takenAt: snapshot.takenAt,
      filesBytes: Number(snapshot.categories[categoryName].filesBytes)
    }));
  if (points.length < 2) return null;
  const first = points[0];
  const last = points[points.length - 1];
  if (first.takenAt === last.takenAt) return null;
  const deltaBytes = last.filesBytes - first.filesBytes;
  return {
    fromTakenAt: first.takenAt,
    toTakenAt: last.takenAt,
    fromBytes: first.filesBytes,
    toBytes: last.filesBytes,
    deltaBytes,
    percent: first.filesBytes > 0 ? (deltaBytes / first.filesBytes) * 100 : null
  };
}
