// Wish list rules shared by the server routes, the UI, and the browser-only demo preview.

export const MAX_WISH_NAME_LENGTH = 200;
export const MAX_WISH_DEVELOPER_LENGTH = 120;
export const MAX_WISH_URL_LENGTH = 2000;
export const MAX_WISH_DESCRIPTION_LENGTH = 2000;
export const MAX_WISH_NOTE_LENGTH = 1000;

export const WISH_STATUS_OPTIONS = [
  { value: 'wanted', label: 'Wanted' },
  { value: 'available', label: 'Available' },
  { value: 'declined', label: 'Declined' }
];

export function wishStatusLabel(value) {
  return WISH_STATUS_OPTIONS.find((item) => item.value === value)?.label || 'Wanted';
}

// People are shown by the part of their email address before the @.
export function displayName(email) {
  return String(email || '').split('@')[0];
}

const text = (value) => (typeof value === 'string' ? value.trim() : '');

function webUrl(value) {
  try {
    // "example.com/product" is accepted and treated as https.
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname.includes('.') ? url.href : '';
  } catch {
    return '';
  }
}

export function checkWishInput(input) {
  const name = text(input?.name);
  const developer = text(input?.developer);
  const rawUrl = text(input?.url);
  const description = text(input?.description);
  const url = webUrl(rawUrl);

  let problem = '';
  if (!name) problem = 'Enter the product name.';
  else if (name.length > MAX_WISH_NAME_LENGTH) problem = `Product name must be ${MAX_WISH_NAME_LENGTH} characters or fewer.`;
  else if (!rawUrl) problem = 'Enter the product URL.';
  else if (!url || url.length > MAX_WISH_URL_LENGTH) problem = 'Enter a valid web address (http or https) for the product.';
  else if (!developer) problem = 'Enter the developer.';
  else if (developer.length > MAX_WISH_DEVELOPER_LENGTH) problem = `Developer must be ${MAX_WISH_DEVELOPER_LENGTH} characters or fewer.`;
  else if (description.length > MAX_WISH_DESCRIPTION_LENGTH) problem = `Description must be ${MAX_WISH_DESCRIPTION_LENGTH} characters or fewer.`;

  return { problem, value: { name, developer, url, description } };
}

const nameKey = (value) => text(value).toLowerCase().replace(/[^\p{L}\p{N}+]+/gu, '');
const urlKey = (value) => webUrl(text(value)).toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+(?=$|\?|#)/, '');

// A likely duplicate has the same product URL, or the same name ignoring case and punctuation.
export function findDuplicateWish(wishes, input, ignoreId = '') {
  const name = nameKey(input?.name);
  const url = urlKey(input?.url);
  const matches = wishes.filter((wish) => wish.id !== ignoreId
    && ((name && nameKey(wish.name) === name) || (url && urlKey(wish.url) === url)));
  return matches.find((wish) => wish.status === 'wanted') || matches[0] || null;
}
