import { Prisma } from '../../generated/prisma/client.js';
import { describe, expect, it } from 'vitest';

import {
  calculateNormalizedPrice,
  comparisonBasisForDimension,
  freshnessFor,
  isExpiredInTashkent,
} from './normalized-price.js';

const decimal = (value: string): Prisma.Decimal => new Prisma.Decimal(value);

describe('approved normalized price across supported dimensions (D-03)', () => {
  it('normalizes a volume piece offer to price per liter', () => {
    const result = calculateNormalizedPrice(
      decimal('15000'),
      { dimension: 'volume', baseQuantity: '1500.000' },
      'piece',
      null,
    );
    // 15 000 UZS for 1.5 L = 10 000 UZS per liter.
    expect(result).toEqual({ value: '10000.000000', basis: 'per_liter' });
  });

  it('normalizes a volume box offer using pack quantity', () => {
    const result = calculateNormalizedPrice(
      decimal('60000'),
      { dimension: 'volume', baseQuantity: '1500.000' },
      'box',
      6,
    );
    // 60 000 UZS for 6 x 1.5 L = 9 L = 6 666.666667 UZS per liter.
    expect(result).toEqual({ value: '6666.666667', basis: 'per_liter' });
  });

  it('normalizes a mass box offer to price per kilogram', () => {
    const result = calculateNormalizedPrice(
      decimal('240000'),
      { dimension: 'mass', baseQuantity: '500.000' },
      'box',
      20,
    );
    // 240 000 UZS for 20 x 500 g = 10 kg = 24 000 UZS per kg.
    expect(result).toEqual({ value: '24000.000000', basis: 'per_kg' });
  });

  it('normalizes a mass piece offer to price per kilogram', () => {
    const result = calculateNormalizedPrice(
      decimal('12500'),
      { dimension: 'mass', baseQuantity: '500.000' },
      'piece',
      null,
    );
    // 12 500 UZS for 500 g = 25 000 UZS per kg.
    expect(result).toEqual({ value: '25000.000000', basis: 'per_kg' });
  });

  it('normalizes count offers to price per piece with and without pack quantity', () => {
    const piece = calculateNormalizedPrice(
      decimal('3500'),
      { dimension: 'count', baseQuantity: '1' },
      'piece',
      null,
    );
    const box = calculateNormalizedPrice(
      decimal('36000'),
      { dimension: 'count', baseQuantity: '1' },
      'box',
      12,
    );
    expect(piece).toEqual({ value: '3500.000000', basis: 'per_piece' });
    expect(box).toEqual({ value: '3000.000000', basis: 'per_piece' });
  });

  it('rounds half-up at six decimal places', () => {
    const result = calculateNormalizedPrice(
      decimal('100'),
      { dimension: 'volume', baseQuantity: '500' },
      'box',
      3,
    );
    // 100 / 1.5 = 66.6666666... -> 66.666667
    expect(result).toEqual({ value: '66.666667', basis: 'per_liter' });
  });

  it('maps dimensions to the approved comparison basis', () => {
    expect(comparisonBasisForDimension('count')).toBe('per_piece');
    expect(comparisonBasisForDimension('mass')).toBe('per_kg');
    expect(comparisonBasisForDimension('volume')).toBe('per_liter');
  });
});

describe('approved freshness thresholds (ODR-B03, TZ baseline)', () => {
  const now = new Date('2026-12-20T12:00:00.000Z');
  const daysAgo = (days: number): Date => new Date(now.getTime() - days * 86_400_000);

  it('uses 0-3 fresh, 4-7 update recommended, 8-14 stale, 15+ excluded', () => {
    expect(freshnessFor(daysAgo(0), now)).toBe('fresh');
    expect(freshnessFor(daysAgo(3), now)).toBe('fresh');
    expect(freshnessFor(daysAgo(4), now)).toBe('update_recommended');
    expect(freshnessFor(daysAgo(7), now)).toBe('update_recommended');
    expect(freshnessFor(daysAgo(8), now)).toBe('stale');
    expect(freshnessFor(daysAgo(14), now)).toBe('stale');
    expect(freshnessFor(daysAgo(15), now)).toBe('excluded');
  });

  it('evaluates price validity in the Tashkent calendar', () => {
    expect(isExpiredInTashkent(null, now)).toBe(false);
    expect(isExpiredInTashkent(new Date('2026-12-20'), now)).toBe(false);
    expect(isExpiredInTashkent(new Date('2026-12-19'), now)).toBe(true);
  });
});
