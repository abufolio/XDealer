import { describe, expect, it } from 'vitest';

import {
  buildOfferPath,
  buildSearchPath,
  defaultSearchState,
  parseOfferState,
  parseSearchState,
} from './search-params';

describe('store search URL state', () => {
  it('uses safe defaults when params are absent or invalid', () => {
    const empty = parseSearchState(new URLSearchParams(''));
    expect(empty).toEqual({
      q: '',
      brand: '',
      category: '',
      barcode: '',
      sort: 'relevance',
      page: 1,
      limit: 20,
    });
    expect(defaultSearchState()).toEqual(empty);

    const invalid = parseSearchState(
      new URLSearchParams('sort=price_asc&page=abc&limit=999&q=%20%20'),
    );
    expect(invalid.sort).toBe('relevance');
    expect(invalid.page).toBe(1);
    expect(invalid.limit).toBe(100);
    expect(invalid.q).toBe('');
  });

  it('clamps pagination depth and string lengths to backend limits', () => {
    const deep = parseSearchState(
      new URLSearchParams('page=9999&limit=100'),
    );
    expect(deep.limit).toBe(100);
    expect(deep.page).toBe(100);
    expect(deep.page * deep.limit).toBeLessThanOrEqual(10_000);

    const long = parseSearchState(
      new URLSearchParams(`q=${'a'.repeat(150)}&brand=${'b'.repeat(150)}`),
    );
    expect(long.q).toHaveLength(100);
    expect(long.brand).toHaveLength(120);
  });

  it('builds canonical search paths with encoded company ids and defaults omitted', () => {
    const state = parseSearchState(
      new URLSearchParams('q=milk&brand=Fresh&category=Dairy&barcode=478&sort=name&page=2'),
    );
    expect(buildSearchPath('company/1', state)).toBe(
      '/store/company%2F1/search?q=milk&brand=Fresh&category=Dairy&barcode=478&sort=name&page=2',
    );
    expect(
      buildSearchPath('company-1', { ...state, q: '', brand: '', category: '', barcode: '', sort: 'relevance', page: 1 }),
    ).toBe('/store/company-1/search');
  });

  it('parses and builds offer comparison URLs with server sort values', () => {
    const defaults = parseOfferState(new URLSearchParams(''));
    expect(defaults).toEqual({ page: 1, limit: 20, sort: 'price_asc' });
    expect(buildOfferPath('company-1', 'product-1', defaults)).toBe(
      '/store/company-1/products/product-1',
    );

    const desc = parseOfferState(new URLSearchParams('sort=price_desc&page=2'));
    expect(desc).toEqual({ page: 2, limit: 20, sort: 'price_desc' });
    expect(buildOfferPath('company-1', 'product-1', desc)).toBe(
      '/store/company-1/products/product-1?sort=price_desc&page=2',
    );

    expect(parseOfferState(new URLSearchParams('sort=bad')).sort).toBe('price_asc');
  });
});
