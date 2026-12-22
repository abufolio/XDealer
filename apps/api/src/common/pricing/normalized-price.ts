import { Prisma } from '../../generated/prisma/client.js';

export const FRESH_DAYS = 3;
export const UPDATE_RECOMMENDED_DAYS = 7;
export const STALE_DAYS = 14;
export const MAX_ELIGIBLE_FRESHNESS_DAYS = 15;
export const MILLIS_PER_DAY = 86_400_000;

export type OfferFreshness = 'fresh' | 'update_recommended' | 'stale' | 'excluded';

export function comparisonBasisForDimension(
  dimension: string,
): 'per_piece' | 'per_kg' | 'per_liter' {
  if (dimension === 'mass') {
    return 'per_kg';
  }
  if (dimension === 'volume') {
    return 'per_liter';
  }
  return 'per_piece';
}

/**
 * Approved normalized-price formula (MVP_DOMAIN_BASELINE §2).
 *
 * Uses Prisma.Decimal only. Never uses JavaScript floating-point arithmetic.
 */
export function calculateNormalizedPrice(
  price: Prisma.Decimal,
  product: { readonly dimension: string; readonly baseQuantity: Prisma.Decimal | string },
  sellingUnit: string,
  packQuantity: number | null,
): { value: string; basis: string } {
  const baseQuantity = new Prisma.Decimal(product.baseQuantity.toString());
  const multiplier =
    sellingUnit === 'box' ? new Prisma.Decimal(packQuantity ?? 1) : new Prisma.Decimal(1);
  const totalContent = baseQuantity.mul(multiplier);

  let comparisonQuantity = totalContent;
  const basis = comparisonBasisForDimension(product.dimension);
  if (product.dimension === 'mass' || product.dimension === 'volume') {
    comparisonQuantity = totalContent.div(1000);
  }

  const normalized = price.div(comparisonQuantity).toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP);
  return { value: normalized.toFixed(6), basis };
}

export function freshnessFor(lastConfirmedAt: Date, now: Date): OfferFreshness {
  const days = Math.max(
    0,
    Math.floor((now.getTime() - lastConfirmedAt.getTime()) / MILLIS_PER_DAY),
  );
  if (days <= FRESH_DAYS) {
    return 'fresh';
  }
  if (days <= UPDATE_RECOMMENDED_DAYS) {
    return 'update_recommended';
  }
  if (days <= STALE_DAYS) {
    return 'stale';
  }
  return 'excluded';
}

export function tashkentCalendarDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tashkent',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function isExpiredInTashkent(priceValidUntil: Date | null, now: Date): boolean {
  if (priceValidUntil === null) {
    return false;
  }
  return tashkentCalendarDate(now) > priceValidUntil.toISOString().slice(0, 10);
}

/**
 * Database-side equivalent of `calculateNormalizedPrice`.
 *
 * PostgreSQL NUMERIC division followed by ROUND(..., 6) rounds half away from
 * zero, which equals HALF_UP for the positive prices and quantities allowed by
 * the schema. The SQL and Decimal implementations are tested against each other.
 */
export function buildNormalizedPriceSql(columns: {
  readonly price: Prisma.Sql;
  readonly baseQuantity: Prisma.Sql;
  readonly dimension: Prisma.Sql;
  readonly sellingUnit: Prisma.Sql;
  readonly packQuantity: Prisma.Sql;
}): Prisma.Sql {
  const totalContent = Prisma.sql`(${columns.baseQuantity} * CASE WHEN ${columns.sellingUnit} = 'box' THEN ${columns.packQuantity}::numeric ELSE 1 END)`;
  return Prisma.sql`ROUND(
    ${columns.price} / CASE
      WHEN ${columns.dimension} = 'mass' THEN ${totalContent} / 1000
      WHEN ${columns.dimension} = 'volume' THEN ${totalContent} / 1000
      ELSE ${totalContent}
    END
  , 6)`;
}
