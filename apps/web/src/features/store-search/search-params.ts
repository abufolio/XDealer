export const DEFAULT_STORE_LIMIT = 20;
export const MAX_STORE_LIMIT = 100;
export const MAX_STORE_PAGE_DEPTH = 10_000;

export type SearchSort = 'relevance' | 'name';
export type OfferSort = 'price_asc' | 'price_desc';

export interface StoreSearchState {
  readonly q: string;
  readonly brand: string;
  readonly category: string;
  readonly barcode: string;
  readonly sort: SearchSort;
  readonly page: number;
  readonly limit: number;
}

export interface OfferListState {
  readonly page: number;
  readonly limit: number;
  readonly sort: OfferSort;
}

export interface SearchParamsReader {
  get(name: string): string | null;
}

function readText(
  params: SearchParamsReader,
  key: string,
  maxLength: number,
): string {
  const value = params.get(key);
  if (value === null) {
    return '';
  }
  return value.trim().slice(0, maxLength);
}

function readPositiveInt(value: string | null, fallback: number): number {
  if (value === null) {
    return fallback;
  }
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return fallback;
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return fallback;
  }
  return parsed;
}

function clampPage(page: number, limit: number): number {
  const maxPage = Math.max(1, Math.floor(MAX_STORE_PAGE_DEPTH / limit));
  return Math.min(page, maxPage);
}

function readLimit(params: SearchParamsReader): number {
  const raw = readPositiveInt(params.get('limit'), DEFAULT_STORE_LIMIT);
  return Math.min(raw, MAX_STORE_LIMIT);
}

export function defaultSearchState(): StoreSearchState {
  return {
    q: '',
    brand: '',
    category: '',
    barcode: '',
    sort: 'relevance',
    page: 1,
    limit: DEFAULT_STORE_LIMIT,
  };
}

export function parseSearchState(params: SearchParamsReader): StoreSearchState {
  const limit = readLimit(params);
  const requestedPage = readPositiveInt(params.get('page'), 1);
  const sort: SearchSort = params.get('sort') === 'name' ? 'name' : 'relevance';
  return {
    q: readText(params, 'q', 100),
    brand: readText(params, 'brand', 120),
    category: readText(params, 'category', 120),
    barcode: readText(params, 'barcode', 64),
    sort,
    page: clampPage(requestedPage, limit),
    limit,
  };
}

export function buildSearchQuery(state: StoreSearchState): string {
  const params = new URLSearchParams();
  if (state.q !== '') params.set('q', state.q);
  if (state.brand !== '') params.set('brand', state.brand);
  if (state.category !== '') params.set('category', state.category);
  if (state.barcode !== '') params.set('barcode', state.barcode);
  if (state.sort !== 'relevance') params.set('sort', state.sort);
  if (state.page > 1) params.set('page', String(state.page));
  if (state.limit !== DEFAULT_STORE_LIMIT) params.set('limit', String(state.limit));
  return params.toString();
}

export function buildSearchPath(companyId: string, state: StoreSearchState): string {
  const query = buildSearchQuery(state);
  const base = `/store/${encodeURIComponent(companyId)}/search`;
  return query === '' ? base : `${base}?${query}`;
}

export function hasActiveSearchFilters(state: StoreSearchState): boolean {
  return (
    state.q !== '' ||
    state.brand !== '' ||
    state.category !== '' ||
    state.barcode !== ''
  );
}

export function parseOfferState(params: SearchParamsReader): OfferListState {
  const limit = readLimit(params);
  const requestedPage = readPositiveInt(params.get('page'), 1);
  const sort: OfferSort = params.get('sort') === 'price_desc' ? 'price_desc' : 'price_asc';
  return {
    page: clampPage(requestedPage, limit),
    limit,
    sort,
  };
}

export function buildOfferQuery(state: OfferListState): string {
  const params = new URLSearchParams();
  if (state.sort !== 'price_asc') params.set('sort', state.sort);
  if (state.page > 1) params.set('page', String(state.page));
  if (state.limit !== DEFAULT_STORE_LIMIT) params.set('limit', String(state.limit));
  return params.toString();
}

export function buildOfferPath(
  companyId: string,
  productId: string,
  state: OfferListState,
): string {
  const query = buildOfferQuery(state);
  const base = `/store/${encodeURIComponent(companyId)}/products/${encodeURIComponent(productId)}`;
  return query === '' ? base : `${base}?${query}`;
}
