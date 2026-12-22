import {
  apiClient,
  type ApiClient,
  type ApiMethodOptions,
} from './client';
import type {
  DataEnvelope,
  OfferFreshness,
  PageEnvelope,
  PaginationMeta,
} from './contracts';

/**
 * Store-scoped catalog search result. Prices, dealer counts, and freshness are
 * computed by the backend for the store company in the route.
 */
export interface NormalizedPriceView {
  readonly amount: string;
  readonly currency: 'UZS';
  readonly basis: string;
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

export interface SearchProductsQuery {
  readonly page?: number | undefined;
  readonly limit?: number | undefined;
  readonly q?: string | undefined;
  readonly brand?: string | undefined;
  readonly category?: string | undefined;
  readonly barcode?: string | undefined;
  readonly sort?: 'relevance' | 'name' | undefined;
}

export interface StorePriceView {
  readonly amount: string;
  readonly currency: string;
  readonly sellingUnit: string;
  readonly packQuantity: number | null;
}

/** Booleans only. Destinations are not included in offer comparison data. */
export interface StoreContactChannelsView {
  readonly phone: boolean;
  readonly telegram: boolean;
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

/** Backend response for `GET /companies/:companyId/products/:productId/offers`. */
export interface StoreProductOffersResponse {
  readonly data: StoreProductOffersData;
  readonly meta: PaginationMeta;
}

export interface ListProductOffersQuery {
  readonly page?: number | undefined;
  readonly limit?: number | undefined;
  readonly sort?: 'price_asc' | 'price_desc' | undefined;
}

function resolveClient(options?: ApiMethodOptions): ApiClient {
  return options?.client ?? apiClient;
}

/**
 * `GET /companies/:companyId/search` — company-scoped store search.
 * This is the source for dealer counts and lowest normalized prices.
 */
export async function searchProducts(
  companyId: string,
  query: SearchProductsQuery = {},
  options?: ApiMethodOptions,
): Promise<PageEnvelope<StoreSearchProductView>> {
  const client = resolveClient(options);
  return client.request<PageEnvelope<StoreSearchProductView>>(
    `/companies/${encodeURIComponent(companyId)}/search`,
    {
      method: 'GET',
      query: {
        page: query.page,
        limit: query.limit,
        q: query.q,
        brand: query.brand,
        category: query.category,
        barcode: query.barcode,
        sort: query.sort,
      },
      signal: options?.signal,
    },
  );
}

/**
 * `GET /companies/:companyId/products/:productId/offers` — company-scoped
 * store comparison. Returns public dealer offer data and contact channel
 * availability, never contact destinations.
 */
export async function listProductOffers(
  companyId: string,
  productId: string,
  query: ListProductOffersQuery = {},
  options?: ApiMethodOptions,
): Promise<StoreProductOffersResponse> {
  const client = resolveClient(options);
  return client.request<StoreProductOffersResponse>(
    `/companies/${encodeURIComponent(companyId)}/products/${encodeURIComponent(productId)}/offers`,
    {
      method: 'GET',
      query: {
        page: query.page,
        limit: query.limit,
        sort: query.sort,
      },
      signal: options?.signal,
    },
  );
}

/** Re-exported for callers that read the envelope directly. */
export type StoreProductOffersEnvelope = DataEnvelope<StoreProductOffersData>;
