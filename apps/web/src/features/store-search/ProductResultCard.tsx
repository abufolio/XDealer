'use client';

import type { MouseEvent } from 'react';

import { formatDateTime } from '../../lib/format/datetime';
import { formatDecimalString, formatMoney } from '../../lib/format/money';
import type { StoreSearchProductView } from '../../lib/api/store-search';
import { fillTemplate } from '../../messages';
import { useLocale } from '../../providers/LocaleProvider';
import { ComparisonBasisLabel } from './ComparisonBasisLabel';
import { baseUnitLabel, dimensionLabel } from './labels';

export interface ProductResultCardProps {
  readonly product: StoreSearchProductView;
  readonly companyId: string;
  readonly onOpen: (productId: string) => void;
}

export function ProductResultCard({ product, companyId, onOpen }: ProductResultCardProps) {
  const { locale, dict } = useLocale();
  const href = `/store/${encodeURIComponent(companyId)}/products/${encodeURIComponent(product.id)}`;
  const baseQuantity =
    formatDecimalString(product.baseQuantity, locale, { trimTrailingZeros: true }) ?? '—';
  const lowestPrice = formatMoney(
    product.lowestNormalizedPrice.amount,
    locale,
    {
      currency: product.lowestNormalizedPrice.currency,
      trimTrailingZeros: true,
    },
  );

  function handleClick(event: MouseEvent<HTMLAnchorElement>): void {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    onOpen(product.id);
  }

  return (
    <a className="search-product-card" href={href} onClick={handleClick}>
      <div className="product-card-head">
        <h2 className="product-card-title">{product.name}</h2>
        {product.nameRu !== null && product.nameRu !== product.name && (
          <p className="product-card-subtitle">{product.nameRu}</p>
        )}
      </div>

      <div className="product-meta-list">
        {product.brand !== null && <span>{product.brand}</span>}
        {product.category !== null && <span>{product.category}</span>}
        <span>
          {dimensionLabel(dict, product.dimension)} · {baseQuantity}{' '}
          {baseUnitLabel(dict, product.baseUnit)}
        </span>
      </div>

      <div className="product-price-row">
        <span className="offer-price-label">{dict.storeSearch.lowestPrice}</span>
        <span className="product-price">{lowestPrice}</span>
        <ComparisonBasisLabel basis={product.lowestNormalizedPrice.basis} />
      </div>

      <div className="product-meta-list">
        <span>{fillTemplate(dict.storeSearch.dealerCount, { count: product.dealerCount })}</span>
        <span>
          {dict.storeSearch.lastConfirmation}:{' '}
          {formatDateTime(product.mostRecentOfferConfirmation, locale)}
        </span>
      </div>

      <span className="search-card-action">{dict.storeSearch.openProduct}</span>
    </a>
  );
}
