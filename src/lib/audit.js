// Metadata audit criteria, shared by the admin audit route and the browser-only demo audit.

function isBlankValue(value) {
  return value === null || value === undefined || value === '';
}

// Returns the labels of the audited fields a product is still missing.
export function auditMissing(product) {
  const checks = [
    ['Product image', !product.image],
    ['Description', !product.description?.trim()],
    ['Installation instructions', !product.instructions?.trim()],
    ['Software date / version', !product.date?.trim()],
    ['Developer', !product.maker?.trim()],
    ['Vendor website', !product.website?.trim()],
    ['Product website', !product.productWebsite?.trim()],
    ['Release group', !product.releaseGroup?.trim()],
    // £0 is a completed value, so only a blank value counts as missing.
    ['Current value', isBlankValue(product.currentValueGbp)],
    ['At least one tag', !product.tags?.length],
    ['Version date checked', !product.versionCheckedOn?.trim()]
  ];
  return checks.filter(([, missing]) => missing).map(([name]) => name);
}
