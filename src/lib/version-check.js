// Shared by the browser form and the server. The rule applies only when the date is new or changed.
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// Today's calendar date in UK time, as YYYY-MM-DD.
export function londonToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = (type) => parts.find((item) => item.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

// One calendar month before the date, clamped to the end of a shorter month (31 Mar -> 28/29 Feb).
export function oneMonthBefore(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number);
  const previousMonth = month === 1 ? 12 : month - 1;
  const previousYear = month === 1 ? year - 1 : year;
  const lastDay = new Date(Date.UTC(previousYear, previousMonth, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDay);
  return `${previousYear}-${String(previousMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

// Returns an error message, or '' when the value is acceptable.
export function versionCheckProblem(next, previous, today = londonToday()) {
  if (!next || next === previous) return '';
  if (!isIsoDate(next)) return 'Version date checked must be a valid date.';
  if (next > today) return 'Version date checked cannot be in the future.';
  if (next < oneMonthBefore(today)) return 'Version date checked must be within the last month.';
  return '';
}

// Display as UK format, dd.mm.yyyy.
export function formatUkDate(isoDate) {
  if (!isIsoDate(isoDate)) return '';
  const [year, month, day] = isoDate.split('-');
  return `${day}.${month}.${year}`;
}
