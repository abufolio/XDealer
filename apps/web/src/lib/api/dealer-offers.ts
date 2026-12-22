import {
  apiClient,
  type ApiClient,
  type ApiMethodOptions,
} from './client';
import type {
  AvailabilityStatus,
  DataEnvelope,
  OfferFreshness,
  OfferStatus,
  PageEnvelope,
  SellingUnit,
} from './contracts';

/** Dealer offer wire shape from the Dealer Offers controller. */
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

export interface ListOffersQuery {
  readonly page?: number | undefined;
  readonly limit?: number | undefined;
  readonly status?: OfferStatus | undefined;
  readonly availabilityStatus?: AvailabilityStatus | undefined;
  readonly productId?: string | undefined;
}

export interface CreateOfferInput {
  readonly productId: string;
  /** Decimal string agreed with the backend DTO, for example "12500.00". */
  readonly price: string;
  readonly sellingUnit: SellingUnit;
  readonly packQuantity?: number | null | undefined;
  readonly minOrderQty: number;
  readonly availabilityStatus: AvailabilityStatus;
  readonly priceValidUntil?: string | null | undefined;
}

/** PATCH input: productId is intentionally not accepted. */
export interface UpdateOfferInput {
  readonly price?: string | undefined;
  readonly sellingUnit?: SellingUnit | undefined;
  readonly packQuantity?: number | null | undefined;
  readonly minOrderQty?: number | undefined;
  readonly availabilityStatus?: AvailabilityStatus | undefined;
  readonly priceValidUntil?: string | null | undefined;
}

function resolveClient(options?: ApiMethodOptions): ApiClient {
  return options?.client ?? apiClient;
}

function offerPath(companyId: string, offerId?: string): string {
  const base = `/companies/${encodeURIComponent(companyId)}/offers`;
  return offerId === undefined ? base : `${base}/${encodeURIComponent(offerId)}`;
}

/** `GET /companies/:companyId/offers` — company-scoped dealer offer list. */
export async function listOffers(
  companyId: string,
  query: ListOffersQuery = {},
  options?: ApiMethodOptions,
): Promise<PageEnvelope<OfferView>> {
  const client = resolveClient(options);
  return client.request<PageEnvelope<OfferView>>(offerPath(companyId), {
    method: 'GET',
    query: {
      page: query.page,
      limit: query.limit,
      status: query.status,
      availabilityStatus: query.availabilityStatus,
      productId: query.productId,
    },
    signal: options?.signal,
  });
}

/** `GET /companies/:companyId/offers/:offerId`. */
export async function getOffer(
  companyId: string,
  offerId: string,
  options?: ApiMethodOptions,
): Promise<OfferView> {
  const client = resolveClient(options);
  const response = await client.request<DataEnvelope<OfferView>>(
    offerPath(companyId, offerId),
    { method: 'GET', signal: options?.signal },
  );
  return response.data;
}

/**
 * `POST /companies/:companyId/offers`. A retry after the known pre-execution
 * authentication rejection is allowed; no other automatic replay occurs.
 */
export async function createOffer(
  companyId: string,
  input: CreateOfferInput,
  options?: ApiMethodOptions,
): Promise<OfferView> {
  const client = resolveClient(options);
  const body: Record<string, unknown> = {
    productId: input.productId,
    price: input.price,
    sellingUnit: input.sellingUnit,
    minOrderQty: input.minOrderQty,
    availabilityStatus: input.availabilityStatus,
  };
  if (input.packQuantity !== undefined) body['packQuantity'] = input.packQuantity;
  if (input.priceValidUntil !== undefined) body['priceValidUntil'] = input.priceValidUntil;

  const response = await client.request<DataEnvelope<OfferView>>(offerPath(companyId), {
    method: 'POST',
    body,
    signal: options?.signal,
  });
  return response.data;
}

/**
 * `PATCH /companies/:companyId/offers/:offerId`. This mutation is not
 * idempotent, so it is never replayed after an ordinary failure. The only
 * allowed retry is the client's one-time 401 AUTH_INVALID_TOKEN flow, which
 * the backend raises before the controller or body executes.
 */
export async function updateOffer(
  companyId: string,
  offerId: string,
  input: UpdateOfferInput,
  options?: ApiMethodOptions,
): Promise<OfferView> {
  const client = resolveClient(options);
  const body: Record<string, unknown> = {};
  if (input.price !== undefined) body['price'] = input.price;
  if (input.sellingUnit !== undefined) body['sellingUnit'] = input.sellingUnit;
  if (input.packQuantity !== undefined) body['packQuantity'] = input.packQuantity;
  if (input.minOrderQty !== undefined) body['minOrderQty'] = input.minOrderQty;
  if (input.availabilityStatus !== undefined) {
    body['availabilityStatus'] = input.availabilityStatus;
  }
  if (input.priceValidUntil !== undefined) body['priceValidUntil'] = input.priceValidUntil;

  const response = await client.request<DataEnvelope<OfferView>>(
    offerPath(companyId, offerId),
    {
      method: 'PATCH',
      body,
      signal: options?.signal,
    },
  );
  return response.data;
}

/** `POST /companies/:companyId/offers/:offerId/confirm` — 201. */
export async function confirmOffer(
  companyId: string,
  offerId: string,
  options?: ApiMethodOptions,
): Promise<OfferView> {
  const client = resolveClient(options);
  const response = await client.request<DataEnvelope<OfferView>>(
    `${offerPath(companyId, offerId)}/confirm`,
    { method: 'POST', signal: options?.signal },
  );
  return response.data;
}

/** `POST /companies/:companyId/offers/:offerId/archive` — 201. */
export async function archiveOffer(
  companyId: string,
  offerId: string,
  options?: ApiMethodOptions,
): Promise<OfferView> {
  const client = resolveClient(options);
  const response = await client.request<DataEnvelope<OfferView>>(
    `${offerPath(companyId, offerId)}/archive`,
    { method: 'POST', signal: options?.signal },
  );
  return response.data;
}
