// Metadata audit criteria, shared by the admin audit route and the browser-only demo audit.
import { parseUkDateToIso } from './version-check.js';

function isBlankValue(value) {
  return value === null || value === undefined || value === '';
}

// Returns the labels of the audited fields a product is still missing.
export function auditMissing(product) {
  const checks = [
    ['Product image', !product.image],
    ['Description', !product.description?.trim()],
    ['Installation instructions', !product.instructions?.trim()],
    // A version date that cannot be read as a calendar date (e.g. legacy free
    // text left behind by the old text field) counts as missing, so the audit
    // lists every such product in one place.
    ['Version date', !parseUkDateToIso(product.date || '')],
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
