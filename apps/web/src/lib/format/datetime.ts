import type { Locale } from '../locale/types';

const DATE_LOCALE: Record<Locale, string> = {
  uz: 'uz-Latn-UZ',
  ru: 'ru-RU',
};

/**
 * Format an API ISO date-time string as a readable day-first local date-time
 * (`DD.MM.YYYY, HH:mm`). The instant is formatted in the viewer's local
 * timezone, matching the previous Intl behaviour. Invalid values return a dash.
 */
export function formatDateTime(value: string | null | undefined, locale: Locale): string {
  if (typeof value !== 'string' || value.trim() === '') {
    return '—';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  try {
    const parts = new Intl.DateTimeFormat(DATE_LOCALE[locale], {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const read = (type: Intl.DateTimeFormatPartTypes): string =>
      parts.find((part) => part.type === type)?.value ?? '';
    const year = read('year');
    const month = read('month');
    const day = read('day');
    const hour = read('hour');
    const minute = read('minute');
    if (year === '' || month === '' || day === '' || hour === '' || minute === '') {
      return '—';
    }
    return `${day}.${month}.${year}, ${hour}:${minute}`;
  } catch {
    return '—';
  }
}

/** Format an API `YYYY-MM-DD` date without timezone drift. */
export function formatDateOnly(value: string | null | undefined, locale: Locale): string {
  if (typeof value !== 'string') {
    return '—';
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (match === null) {
    return '—';
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return '—';
  }
  try {
    const parts = new Intl.DateTimeFormat(DATE_LOCALE[locale], {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'UTC',
    }).formatToParts(date);
    const read = (type: Intl.DateTimeFormatPartTypes): string =>
      parts.find((part) => part.type === type)?.value ?? '';
    const formattedYear = read('year');
    const formattedMonth = read('month');
    const formattedDay = read('day');
    if (formattedYear === '' || formattedMonth === '' || formattedDay === '') {
      return '—';
    }
    return `${formattedDay}.${formattedMonth}.${formattedYear}`;
  } catch {
    return '—';
  }
}
