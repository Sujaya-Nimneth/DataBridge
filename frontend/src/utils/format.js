const NUMBER_FMT = new Intl.NumberFormat();
const RATE_FMT = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const DATE_MEDIUM_FMT = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const DATE_TIME_FMT = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});
const WEEKDAY_UTC_FMT = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  timeZone: 'UTC',
});
const DATE_MEDIUM_UTC_FMT = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeZone: 'UTC',
});
const TIME_HMS_FMT = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

export function formatNumber(n) {
  if (n === null || n === undefined) return '–';
  return NUMBER_FMT.format(n);
}

export function formatRate(n) {
  if (n === null || n === undefined) return '–';
  return `${RATE_FMT.format(n)} rows/s`;
}

export function formatDate(ts) {
  if (!ts) return '–';
  return DATE_MEDIUM_FMT.format(new Date(ts));
}

export function formatDateTime(ts) {
  if (!ts) return '–';
  return DATE_TIME_FMT.format(new Date(ts));
}

export function formatLogTime(ts) {
  if (!ts) return '';
  return TIME_HMS_FMT.format(new Date(ts));
}

export function formatRelativeTime(ts) {
  if (!ts) return '';
  const date = new Date(ts);
  const diff = Date.now() - date;
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return DATE_MEDIUM_FMT.format(date);
}

export function formatDuration(start, end) {
  if (!start) return '–';
  const s = new Date(start);
  const e = end ? new Date(end) : new Date();
  const diff = Math.max(0, Math.floor((e - s) / 1000));
  if (diff < 60) return `${diff}s`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ${diff % 60}s`;
  return `${Math.floor(diff / 3600)}h ${Math.floor((diff % 3600) / 60)}m`;
}

export function formatCalendarDate(isoDate) {
  const [year, month, dayOfMonth] = String(isoDate).split('-').map(Number);
  const utcDate = new Date(Date.UTC(year, (month || 1) - 1, dayOfMonth || 1));
  return {
    weekday: WEEKDAY_UTC_FMT.format(utcDate),
    full: DATE_MEDIUM_UTC_FMT.format(utcDate),
  };
}
