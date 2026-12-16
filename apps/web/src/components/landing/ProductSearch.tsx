'use client';

import { type FocusEvent, useId, useMemo, useState } from 'react';
import {
  DEMO_OFFER_PRODUCT_IDS,
  DEMO_PRODUCTS,
  findCategory,
} from '../../features/landing/data';
import { formatPrice, matchesProductQuery } from '../../features/landing/format';
import type { DemoProduct } from '../../features/landing/types';
import type { Dictionary } from '../../messages';
import { useLanding } from './context';
import { Icon } from './Icon';
import { ProductVisual } from './ProductVisual';

const REGION_KEYS: Array<keyof Dictionary['regions']> = [
  'namangan',
  'fargona',
  'andijan',
  'tashkent',
];

export function ProductSearch() {
  const { dict, locale, notify, openComparison } = useLanding();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [region, setRegion] = useState<keyof Dictionary['regions']>('namangan');
  const inputId = useId();
  const listId = useId();
  const regionId = useId();

  const suggestions = useMemo(() => {
    return DEMO_PRODUCTS.filter((product) => {
      const category = findCategory(product.category);
      return matchesProductQuery(product, query, category ? category.title[locale] : '');
    }).slice(0, 6);
  }, [query, locale]);

  const showPanel = open && (suggestions.length > 0 || query.trim() !== '');
  const activeProduct = suggestions[activeIndex];

  function selectProduct(product: DemoProduct) {
    setQuery(product.name);
    setOpen(false);
    if (DEMO_OFFER_PRODUCT_IDS.has(product.id)) {
      openComparison(product.id);
    } else {
      notify(dict.products.noOffersToast);
    }
  }

  function handleSubmit() {
    if (activeProduct !== undefined) {
      selectProduct(activeProduct);
    }
  }

  function handleInputFocus(event: FocusEvent<HTMLInputElement>) {
    setOpen(true);
    const form = event.currentTarget.form;
    if (!form || typeof window === 'undefined') {
      return;
    }
    // On stacked layouts the panel sits low in the hero. Move it to the top of
    // the viewport so the suggestions below it stay visible.
    if (window.matchMedia('(max-width: 820px)').matches) {
      const rect = form.getBoundingClientRect();
      if (rect.bottom + 260 > window.innerHeight) {
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        form.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
      }
    }
  }

  return (
    <form
      className="search-panel"
      role="search"
      aria-label={dict.search.label}
      onSubmit={(event) => {
        event.preventDefault();
        handleSubmit();
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOpen(false);
        }
      }}
    >
      <div className="search-row">
        <div className="search-main">
          <label htmlFor={inputId} className="search-label">
            {dict.search.label}
          </label>
          <div className="search-input-wrap">
            <Icon name="search" size={20} className="search-input-icon" />
            <input
              id={inputId}
              name="q"
              type="search"
              className="search-input"
              placeholder={dict.search.placeholder}
              value={query}
              autoComplete="off"
              role="combobox"
              aria-expanded={showPanel}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={
                showPanel && activeProduct !== undefined
                  ? `${listId}-option-${activeIndex}`
                  : undefined
              }
              onFocus={handleInputFocus}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
                setOpen(true);
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  setOpen(true);
                  setActiveIndex((index) =>
                    suggestions.length === 0 ? 0 : (index + 1) % suggestions.length,
                  );
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  setActiveIndex((index) =>
                    suggestions.length === 0
                      ? 0
                      : (index - 1 + suggestions.length) % suggestions.length,
                  );
                } else if (event.key === 'Escape') {
                  if (showPanel) {
                    event.preventDefault();
                    event.stopPropagation();
                    setOpen(false);
                  }
                } else if (event.key === 'Enter' && showPanel) {
                  event.preventDefault();
                  handleSubmit();
                }
              }}
            />
          </div>
        </div>

        <div className="search-location">
          <label htmlFor={regionId} className="search-label">
            {dict.search.locationLabel}
          </label>
          <div className="search-select-wrap">
            <Icon name="mapPin" size={18} className="search-select-icon" />
            <select
              id={regionId}
              className="search-select"
              value={region}
              onChange={(event) => {
                const value = event.target.value;
                if (REGION_KEYS.some((key) => key === value)) {
                  setRegion(value as keyof Dictionary['regions']);
                }
              }}
            >
              {REGION_KEYS.map((key) => (
                <option key={key} value={key}>
                  {dict.regions[key]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <button type="submit" className="btn btn-primary search-submit">
          <span className="search-submit-label">{dict.search.submit}</span>
          <Icon name="search" size={18} />
        </button>
      </div>

      {showPanel && (
        <div className="search-dropdown">
          {suggestions.length > 0 ? (
            <>
              <div className="search-dropdown-title">{dict.search.suggestionsTitle}</div>
              <ul
                id={listId}
                role="listbox"
                aria-label={dict.search.suggestionsTitle}
                className="suggestion-list"
              >
                {suggestions.map((product, index) => {
                  const category = findCategory(product.category);
                  const hasOffers = DEMO_OFFER_PRODUCT_IDS.has(product.id);
                  return (
                    <li key={product.id} role="presentation">
                      <button
                        type="button"
                        id={`${listId}-option-${index}`}
                        role="option"
                        aria-selected={index === activeIndex}
                        className={
                          index === activeIndex ? 'suggestion is-active' : 'suggestion'
                        }
                        onMouseEnter={() => setActiveIndex(index)}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => selectProduct(product)}
                      >
                        <ProductVisual visual={product.visual} className="suggestion-thumb" />
                        <span className="suggestion-main">
                          <span className="suggestion-name">{product.name}</span>
                          <span className="suggestion-meta">
                            {product.brand} · {product.size}
                            {category ? ` · ${dict.search.categoryPrefix}: ${category.title[locale]}` : ''}
                          </span>
                          <span className="suggestion-barcode">
                            {dict.search.barcodePrefix}: {product.barcode}
                          </span>
                        </span>
                        {hasOffers && (
                          <span className="suggestion-side">
                            <span className="suggestion-price">
                              {formatPrice(product.lowestPrice)} {dict.common.currency}
                            </span>
                            <span className="suggestion-action">
                              {dict.search.viewOffers}
                              <Icon name="arrowRight" size={15} />
                            </span>
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <p className="search-empty" role="status">
              {dict.search.noResults}
            </p>
          )}
        </div>
      )}

      <p className="search-hint">{dict.search.hint}</p>
    </form>
  );
}
