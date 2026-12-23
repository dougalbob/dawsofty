const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const sizeUnits = { B: 0, KB: 1, MB: 2, GB: 3, TB: 4 };

function archiveSizeBytes(product) {
  const bytes = Number(product.archiveSizeBytes);
  if (Number.isFinite(bytes) && bytes > 0) return bytes;

  const match = String(product.size || '').trim().match(/^([\d,.]+)\s*(B|KB|MB|GB|TB)$/i);
  if (!match) return null;
  const amount = Number(match[1].replace(/,/g, ''));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return amount * (1024 ** sizeUnits[match[2].toUpperCase()]);
}

function textSortValue(product, key) {
  if (key === 'product') return product.name;
  if (key === 'category') return product.category;
  if (key === 'developer') return product.maker;
  return product.name;
}

function compareText(left, right) {
  const a = String(left ?? '').trim();
  const b = String(right ?? '').trim();
  if (!a && b) return 1;
  if (a && !b) return -1;
  return collator.compare(a, b);
}

function compareNames(left, right) {
  return compareText(left.name, right.name)
    || compareText(left.relativePath, right.relativePath)
    || compareText(left.id, right.id);
}

/**
 * Return a sorted copy ordered first by category (the navigation-bar order,
 * which is alphabetical), then by product name within each category.
 * Blank categories sort last. This is the sequence the product detail
 * Previous/Next buttons step through: through one category, then on to the
 * first product of the next category.
 */
export function orderProductsByCategory(products) {
  return [...products].sort((left, right) => {
    const categoryComparison = compareText(left.category, right.category);
    if (categoryComparison) return categoryComparison;
    return compareNames(left, right);
  });
}

/** Return a sorted copy of the catalogue products without changing the original array. */
export function sortCatalogProducts(products, key = 'product', direction = 'asc') {
  const multiplier = direction === 'desc' ? -1 : 1;

  return [...products].sort((left, right) => {
    if (key === 'size') {
      const leftSize = archiveSizeBytes(left);
      const rightSize = archiveSizeBytes(right);
      if (leftSize === null && rightSize !== null) return 1;
      if (leftSize !== null && rightSize === null) return -1;
      if (leftSize !== null && rightSize !== null && leftSize !== rightSize) {
        return (leftSize - rightSize) * multiplier;
      }
    } else {
      const leftValue = textSortValue(left, key);
      const rightValue = textSortValue(right, key);
      const leftMissing = !String(leftValue ?? '').trim();
      const rightMissing = !String(rightValue ?? '').trim();
      if (leftMissing && !rightMissing) return 1;
      if (!leftMissing && rightMissing) return -1;
      const comparison = collator.compare(String(leftValue ?? '').trim(), String(rightValue ?? '').trim());
      if (comparison) return comparison * multiplier;
    }

    return compareNames(left, right);
  });
}
