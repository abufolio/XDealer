import {
  apiClient,
  type ApiClient,
  type ApiMethodOptions,
} from './client';
import type { DataEnvelope, PageEnvelope } from './contracts';

/**
 * Basic public product view from `GET /products`. It does not contain dealer
 * counts, prices, freshness, or contact channels. Store-specific offer data
 * comes from the company-scoped store-search endpoints.
 */
export interface ProductView {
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
  readonly description?: string | null | undefined;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ListProductsQuery {
  readonly page?: number | undefined;
  readonly limit?: number | undefined;
  readonly q?: string | undefined;
  readonly brand?: string | undefined;
  readonly category?: string | undefined;
  readonly barcode?: string | undefined;
  /** The backend DTO accepts a string; use an API-supported value. */
  readonly sort?: string | undefined;
}

function resolveClient(options?: ApiMethodOptions): ApiClient {
  return options?.client ?? apiClient;
}

/** `GET /products` — public basic catalog list. */
export async function listProducts(
  query: ListProductsQuery = {},
  options?: ApiMethodOptions,
): Promise<PageEnvelope<ProductView>> {
  const client = resolveClient(options);
  return client.request<PageEnvelope<ProductView>>('/products', {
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
    auth: false,
    retryOnAuth: false,
    signal: options?.signal,
  });
}

/** `GET /products/:id` — public basic product detail. */
export async function getProduct(
  productId: string,
  options?: ApiMethodOptions,
): Promise<ProductView> {
  const client = resolveClient(options);
  const response = await client.request<DataEnvelope<ProductView>>(
    `/products/${encodeURIComponent(productId)}`,
    {
      method: 'GET',
      auth: false,
      retryOnAuth: false,
      signal: options?.signal,
    },
  );
  return response.data;
}
