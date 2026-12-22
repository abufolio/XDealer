import type { AvailabilityStatus, OfferStatus } from '../../lib/api/contracts';

export interface DealerOfferListState {
  readonly page: number;
  readonly limit: number;
  readonly status?: OfferStatus | undefined;
  readonly availabilityStatus?: AvailabilityStatus | undefined;
  readonly productId?: string | undefined;
}

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

export function parseDealerOfferState(params: URLSearchParams): DealerOfferListState {
  const pageRaw = Number(params.get('page') ?? DEFAULT_PAGE);
  const limitRaw = Number(params.get('limit') ?? DEFAULT_LIMIT);
  const page = Number.isFinite(pageRaw) && pageRaw > 0 ? Math.floor(pageRaw) : DEFAULT_PAGE;
  const limit =
    Number.isFinite(limitRaw) && limitRaw > 0
      ? Math.min(Math.floor(limitRaw), MAX_LIMIT)
      : DEFAULT_LIMIT;
  const status = params.get('status');
  const availability = params.get('availabilityStatus');
  const productId = params.get('productId');
  const state: DealerOfferListState = {
    page,
    limit,
  };
  if (status === 'active' || status === 'archived') {
    (state as { status?: OfferStatus }).status = status;
  }
  if (availability === 'in_stock' || availability === 'out_of_stock') {
    (state as { availabilityStatus?: AvailabilityStatus }).availabilityStatus = availability;
  }
  if (productId !== null && productId.trim() !== '') {
    (state as { productId?: string }).productId = productId.trim();
  }
  return state;
}

export function buildDealerOfferPath(companyId: string, state: DealerOfferListState): string {
  const params = new URLSearchParams();
  if (state.page !== DEFAULT_PAGE) params.set('page', String(state.page));
  if (state.limit !== DEFAULT_LIMIT) params.set('limit', String(state.limit));
  if (state.status !== undefined) params.set('status', state.status);
  if (state.availabilityStatus !== undefined) params.set('availabilityStatus', state.availabilityStatus);
  if (state.productId !== undefined) params.set('productId', state.productId);
  const query = params.toString();
  const base = `/dealer/${encodeURIComponent(companyId)}/offers`;
  return query === '' ? base : `${base}?${query}`;
}