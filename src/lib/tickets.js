export const MAX_TICKET_ATTACHMENTS = 5;
export const MAX_TICKET_DESCRIPTION_LENGTH = 5000;
export const MAX_TICKET_RESPONSE_LENGTH = 5000;
export const MAX_TICKET_IMAGE_BYTES = 10 * 1024 * 1024;

export const TICKET_SAVED_MESSAGE = 'Ticket has been raised for admin and responses will be notified in the UI via the bell icon.';
export const TICKET_UPDATED_MESSAGE = 'Ticket details updated.';

export const TICKET_OS_OPTIONS = [
  { value: 'win', label: 'Win' },
  { value: 'mac', label: 'Mac' },
  { value: 'linux', label: 'Linux' }
];

export const TICKET_R2R_OPTIONS = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
  { value: 'unsure', label: 'Not sure' }
];

export const TICKET_STATUS_OPTIONS = [
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' }
];

export function isR2RReleaseGroup(releaseGroup) {
  return typeof releaseGroup === 'string' && releaseGroup.trim().toLowerCase() === 'r2r';
}

export function isOpenTicketStatus(status) {
  return status === 'open' || status === 'in_progress';
}

export function osLabel(value) {
  return TICKET_OS_OPTIONS.find((item) => item.value === value)?.label || value || 'Unknown';
}

export function r2rLabel(value) {
  return TICKET_R2R_OPTIONS.find((item) => item.value === value)?.label || 'Not answered';
}

export function statusLabel(value) {
  return TICKET_STATUS_OPTIONS.find((item) => item.value === value)?.label || value || 'Open';
}

export function notificationKindLabel(kind) {
  if (kind === 'announcement') return 'News';
  if (kind === 'general') return 'Message';
  if (kind?.startsWith('wish_')) return 'Wish list';
  return 'Ticket';
}
