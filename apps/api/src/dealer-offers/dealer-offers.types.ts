import type { Company, DealerOffer, Product } from '../generated/prisma/client.js';
import {
  freshnessFor,
  isExpiredInTashkent,
  type OfferFreshness,
} from '../common/pricing/normalized-price.js';

export type { OfferFreshness };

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

export interface PublicEligibilityDealer {
  readonly id?: string;
  readonly companyId?: string | null;
}

export function isOfferPubliclyEligible(
  offer: DealerOffer | null | undefined,
  product: Product | null | undefined,
  company: Company | null | undefined,
  storeRegionId: string | null | undefined,
  now: Date,
  dealer?: PublicEligibilityDealer | null,
): boolean {
  if (offer === null || offer === undefined) {
    return false;
  }
  if (product === null || product === undefined) {
    return false;
  }
  if (company === null || company === undefined) {
    return false;
  }
  if (typeof storeRegionId !== 'string' || storeRegionId.length === 0) {
    return false;
  }
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    return false;
  }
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
    dealer === undefined
      ? (company as { dealer?: PublicEligibilityDealer | null }).dealer
      : dealer;
  if (dealerProfile === null || dealerProfile === undefined) {
    return false;
  }
  if (typeof company.id !== 'string' || dealerProfile.companyId !== company.id) {
    return false;
  }

  if (company.status !== 'verified' || company.deletedAt !== null) {
    return false;
  }
  if (typeof company.regionId !== 'string' || company.regionId.length === 0) {
    return false;
  }
  if (company.regionId !== storeRegionId) {
    return false;
  }

  if (
    offer.priceValidUntil !== null &&
    (!(offer.priceValidUntil instanceof Date) ||
      !Number.isFinite(offer.priceValidUntil.getTime()))
  ) {
    return false;
  }
  if (
    !(offer.lastConfirmedAt instanceof Date) ||
    !Number.isFinite(offer.lastConfirmedAt.getTime())
  ) {
    return false;
  }
  if (isExpiredInTashkent(offer.priceValidUntil, now)) {
    return false;
  }
  return freshnessFor(offer.lastConfirmedAt, now) !== 'excluded';
}
