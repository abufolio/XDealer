import type { OfferFreshness } from '../common/pricing/normalized-price.js';

export interface StoreContext {
  readonly companyId: string;
  readonly regionId: string;
}

export interface NormalizedPriceView {
  readonly amount: string;
  readonly currency: 'UZS';
  readonly basis: string;
}

export interface StorePriceView {
  readonly amount: string;
  readonly currency: string;
  readonly sellingUnit: string;
  readonly packQuantity: number | null;
}

export interface StoreContactChannelsView {
  readonly phone: boolean;
  readonly telegram: boolean;
}

export interface StoreSearchProductView {
  readonly id: string;
  readonly name: string;
  readonly nameUz: string;
  readonly nameRu: string | null;
  readonly brand: string | null;
  readonly category: string | null;
  readonly dimension: string;
  readonly baseUnit: string;
  readonly baseQuantity: string;
  readonly barcode: string | null;
  readonly packagingType: string | null;
  readonly dealerCount: number;
  readonly comparisonBasis: string;
  readonly lowestNormalizedPrice: NormalizedPriceView;
  readonly mostRecentOfferConfirmation: string;
}

export interface StoreSearchProductListEnvelope {
  readonly data: readonly StoreSearchProductView[];
  readonly meta: {
    readonly page: number;
    readonly limit: number;
    readonly total: number;
    readonly totalPages: number;
  };
}

export interface StoreProductPublicView {
  readonly id: string;
  readonly name: string;
  readonly nameUz: string;
  readonly nameRu: string | null;
  readonly brand: string | null;
  readonly category: string | null;
  readonly dimension: string;
  readonly baseUnit: string;
  readonly baseQuantity: string;
  readonly barcode: string | null;
  readonly packagingType: string | null;
}

export interface StoreDealerPublicView {
  readonly companyId: string;
  readonly name: string;
  readonly logoUrl: string | null;
}

export interface StoreOfferComparisonView {
  readonly id: string;
  readonly dealer: StoreDealerPublicView;
  readonly price: StorePriceView;
  readonly normalizedPrice: NormalizedPriceView;
  readonly minOrderQty: number;
  readonly availabilityStatus: string;
  readonly freshness: OfferFreshness;
  readonly lastConfirmedAt: string;
  readonly priceValidUntil: string | null;
  readonly contactChannels: StoreContactChannelsView;
}

export interface StoreProductOffersData {
  readonly product: StoreProductPublicView;
  readonly comparisonBasis: string;
  readonly offers: readonly StoreOfferComparisonView[];
}

export interface StoreProductOffersEnvelope {
  readonly data: StoreProductOffersData;
  readonly meta: {
    readonly page: number;
    readonly limit: number;
    readonly total: number;
    readonly totalPages: number;
  };
}
