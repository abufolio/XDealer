import { describe, expect, it } from 'vitest';

import { formatDateOnly, formatDateTime } from './datetime';

describe('formatDateTime', () => {
  it('uses a readable day-first format for Uzbek and Russian', () => {
    const value = '2026-12-20T15:00:00';
    expect(formatDateTime(value, 'uz')).toBe('20.12.2026, 15:00');
    expect(formatDateTime(value, 'ru')).toBe('20.12.2026, 15:00');
  });

  it('preserves the instant in the local timezone', () => {
    const iso = '2026-12-20T10:00:00.000Z';
    const date = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, '0');
    const expected = `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    expect(formatDateTime(iso, 'uz')).toBe(expected);
  });

  it('returns a safe dash for invalid or missing values', () => {
    expect(formatDateTime(null, 'uz')).toBe('—');
    expect(formatDateTime('', 'ru')).toBe('—');
    expect(formatDateTime('not-a-date', 'uz')).toBe('—');
  });
});

describe('formatDateOnly', () => {
  it('formats day-first without timezone drift', () => {
    expect(formatDateOnly('2026-12-20', 'uz')).toBe('20.12.2026');
    expect(formatDateOnly('2026-12-20', 'ru')).toBe('20.12.2026');
    expect(formatDateOnly('2026-02-30', 'uz')).toBe('—');
  });
});
