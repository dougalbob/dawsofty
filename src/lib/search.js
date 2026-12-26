// Shared library search matching. Every search surface (library, vendor and
// tag views) uses the same haystack so product names are always searchable,
// independent of which browser or keyboard produced the query.

// Normalises text for comparison: compatibility forms (full-width letters,
// ligatures), diacritics, no-break and zero-width spaces, repeated whitespace
// and case are all folded away.
export function normalizeSearchText(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000\uFEFF]/g, ' ')
    .replace(/[\u200C\u200D]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// Every searchable field of a product, including its tag names.
export function productSearchText(product) {
  return normalizeSearchText([
    product.name,
    product.maker,
    product.category,
    product.group,
    ...(product.tags || []).map((tag) => tag.name)
  ].filter(Boolean).join(' '));
}

// True when the query is empty or appears (case- and accent-insensitively)
// anywhere in the haystack.
export function matchesSearch(haystack, query) {
  const needle = normalizeSearchText(query);
  return !needle || normalizeSearchText(haystack).includes(needle);
}
