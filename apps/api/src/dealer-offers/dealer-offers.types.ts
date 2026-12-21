import type { Company, DealerOffer, Product } from '../generated/prisma/client.js';

export type OfferFreshness = 'fresh' | 'update_recommended' | 'stale' | 'excluded';

export interface OfferView {
  readonly id: string;
  readonly companyId: string;
  readonly productId: string;
  readonly productName: string;
  readonly productDimension: string;
  readonly productBaseUnit: string;
  readonly productBaseQuantity: string;
  readonly price: string;
  readonly currency: string;
  readonly sellingUnit: string;
  readonly packQuantity: number | null;
  readonly minOrderQty: number;
  readonly availabilityStatus: string;
  readonly priceValidUntil: string | null;
  readonly lastConfirmedAt: string;
  readonly status: string;
  readonly freshness: OfferFreshness;
  readonly normalizedPrice: string;
  readonly normalizedPriceBasis: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface OfferListEnvelope {
  readonly data: readonly OfferView[];
  readonly meta: {
    readonly page: number;
    readonly limit: number;
    readonly total: number;
    readonly totalPages: number;
  };
}

export interface OfferDetailEnvelope {
  readonly data: OfferView;
}

export function toIsoDate(value: Date | null): string | null {
  return value === null ? null : value.toISOString().slice(0, 10);
}

export function toIsoDateTime(value: Date): string {
  return value.toISOString();
}

export function isOfferPubliclyEligible(
  offer: DealerOffer,
  product: Product,
  company: Company,
  storeRegionId: string | null,
  now: Date,
  dealer?: { readonly id: string } | null,
): boolean {
  if (offer.status !== 'active') {
    return false;
  }
  if (product.status !== 'active') {
    return false;
  }
  if (company.type !== 'dealer') {
    return false;
  }
  const dealerProfile =
    dealer === undefined ? (company as { dealer?: { id: string } | null }).dealer : dealer;
  if (dealerProfile === null || dealerProfile === undefined) {
    return false;
  }
  if (company.status !== 'verified' || company.deletedAt !== null) {
    return false;
  }
  if (company.regionId !== storeRegionId) {
    return false;
  }
  if (offer.priceValidUntil !== null) {
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tashkent',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    if (today > offer.priceValidUntil.toISOString().slice(0, 10)) {
      return false;
    }
  }
  const days = Math.max(0, Math.floor((now.getTime() - offer.lastConfirmedAt.getTime()) / 86_400_000));
  return days < 15;
}
