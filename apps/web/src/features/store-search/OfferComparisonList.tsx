'use client';

import { EmptyState } from '../../components/ui';
import type { ApiClient } from '../../lib/api/client';
import type { StoreOfferComparisonView } from '../../lib/api/store-search';
import { useLocale } from '../../providers/LocaleProvider';
import { OfferComparisonCard } from './OfferComparisonCard';

export interface OfferComparisonListProps {
  readonly offers: readonly StoreOfferComparisonView[];
  readonly companyId?: string | undefined;
  readonly productId?: string | undefined;
  readonly productName?: string | undefined;
  readonly client?: ApiClient | undefined;
  readonly onRefreshOffers?: (() => void) | undefined;
}

export function OfferComparisonList({
  offers,
  companyId,
  productId,
  productName,
  client,
  onRefreshOffers,
}: OfferComparisonListProps) {
  const { dict } = useLocale();
  // The server is authoritative for eligibility. Never render excluded offers,
  // and keep the server sort order unchanged.
  const visibleOffers = offers.filter((offer) => offer.freshness !== 'excluded');

  if (visibleOffers.length === 0) {
    return (
      <EmptyState
        title={dict.offers.emptyTitle}
        description={dict.offers.emptyDescription}
      />
    );
  }

  return (
    <ul className="offer-list">
      {visibleOffers.map((offer) => (
        <li key={offer.id}>
          <OfferComparisonCard
            offer={offer}
            companyId={companyId}
            productId={productId}
            productName={productName}
            client={client}
            onRefreshOffers={onRefreshOffers}
          />
        </li>
      ))}
    </ul>
  );
}