'use client';

import { formatPrice, getFreshnessState } from '../../features/landing/format';
import type { DemoDealer, DemoOffer } from '../../features/landing/types';
import { fillTemplate } from '../../messages';
import { useLanding } from './context';
import { Icon } from './Icon';

interface DealerOfferCardProps {
  offer: DemoOffer;
  dealer: DemoDealer;
  isLowest: boolean;
}

export function DealerOfferCard({ offer, dealer, isLowest }: DealerOfferCardProps) {
  const { dict, locale, notify } = useLanding();
  const freshness = getFreshnessState(offer.updatedDaysAgo);
  const updatedLabel =
    offer.updatedDaysAgo === 0
      ? dict.comparison.updatedToday
      : fillTemplate(dict.comparison.updatedDays, { days: offer.updatedDaysAgo });

  return (
    <li className={isLowest ? 'offer-card offer-card-lowest' : 'offer-card'}>
      <div className="offer-cell offer-cell-dealer">
        <span className="cell-label">{dict.comparison.columns.dealer}</span>
        <span className={`dealer-avatar dealer-avatar-${dealer.tone}`} aria-hidden="true">
          {dealer.initials}
        </span>
        <span className="offer-dealer-info">
          <span className="offer-dealer-name">{dealer.name}</span>
          {dealer.verified && (
            <span className="badge badge-green badge-sm">
              <Icon name="shield" size={12} />
              {dict.common.verified}
            </span>
          )}
        </span>
      </div>

      <div className="offer-cell offer-cell-price">
        <span className="cell-label">{dict.comparison.columns.price}</span>
        {isLowest && (
          <span className="lowest-badge">
            <Icon name="check" size={12} />
            {dict.comparison.lowestBadge}
          </span>
        )}
        <span className="offer-price">
          {formatPrice(offer.price)} <small>{dict.common.currency}</small>
        </span>
        <span className="offer-unit">{offer.unit[locale]}</span>
      </div>

      <div className="offer-cell">
        <span className="cell-label">{dict.comparison.columns.minOrder}</span>
        <span className="offer-value">{offer.minOrder[locale]}</span>
      </div>

      <div className="offer-cell">
        <span className="cell-label">{dict.comparison.columns.region}</span>
        <span className="offer-value">{offer.region[locale]}</span>
      </div>

      <div className="offer-cell">
        <span className="cell-label">{dict.comparison.columns.updated}</span>
        <span className="offer-value offer-updated">
          <Icon name="clock" size={14} />
          {updatedLabel}
        </span>
        <span className={`freshness freshness-${freshness}`}>
          {dict.comparison.freshness[freshness]}
        </span>
      </div>

      <div className="offer-cell offer-cell-actions">
        <span className="cell-label">{dict.comparison.columns.actions}</span>
        <div className="offer-actions">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => notify(dict.common.contactToast)}
          >
            <Icon name="phone" size={15} />
            {dict.common.call}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => notify(dict.common.contactToast)}
          >
            <Icon name="send" size={15} />
            {dict.common.telegram}
          </button>
        </div>
      </div>
    </li>
  );
}
