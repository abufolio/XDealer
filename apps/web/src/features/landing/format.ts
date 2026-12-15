import type { DemoProduct, FreshnessState } from './types';

/** Formats a whole UZS amount with a space thousands separator, e.g. 11800 -> "11 800". */
export function formatPrice(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** Formats an ISO date (YYYY-MM-DD) as DD.MM.YYYY without relying on locale data. */
export function formatIsoDate(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) {
    return iso;
  }
  const [year, month, day] = parts;
  return `${day ?? ''}.${month ?? ''}.${year ?? ''}`;
}

/** Freshness bands from the business rules: 0-3 fresh, 4-7 update, 8+ stale. */
export function getFreshnessState(days: number): FreshnessState {
  if (days <= 3) {
    return 'fresh';
  }
  if (days <= 7) {
    return 'update';
  }
  return 'stale';
}

export function hasAnyOffers(productId: string, offerProductIds: ReadonlySet<string>): boolean {
  return offerProductIds.has(productId);
}

export function matchesProductQuery(product: DemoProduct, query: string, categoryTitle: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === '') {
    return true;
  }
  const haystack = [
    product.name,
    product.brand,
    product.size,
    product.barcode,
    categoryTitle,
  ]
    .join(' ')
    .toLowerCase();
  return haystack.includes(needle);
}
