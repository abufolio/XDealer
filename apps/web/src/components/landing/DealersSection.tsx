'use client';

import { DEMO_DEALERS, findCategory } from '../../features/landing/data';
import { useLanding } from './context';
import { Icon } from './Icon';

export function DealersSection() {
  const { dict, locale, notify } = useLanding();

  return (
    <section id="dilerlar" className="section dealers-section">
      <div className="container">
        <div className="section-head section-head-row">
          <div>
            <span className="eyebrow">{dict.dealers.eyebrow}</span>
            <h2 className="section-title">{dict.dealers.title}</h2>
            <p className="section-subtitle">{dict.dealers.subtitle}</p>
          </div>
          <span className="badge badge-neutral sample-badge">{dict.common.sampleBadge}</span>
        </div>

        <div className="dealer-grid">
          {DEMO_DEALERS.map((dealer) => (
            <article key={dealer.id} className="dealer-card">
              <div className="dealer-head">
                <span
                  className={`dealer-avatar dealer-avatar-lg dealer-avatar-${dealer.tone}`}
                  aria-hidden="true"
                >
                  {dealer.initials}
                </span>
                <div className="dealer-title-group">
                  <h3 className="dealer-name">{dealer.name}</h3>
                  {dealer.verified ? (
                    <span className="badge badge-green badge-sm">
                      <Icon name="shield" size={12} />
                      {dict.common.verified}
                    </span>
                  ) : (
                    <span className="badge badge-neutral badge-sm">{dict.common.sampleBadge}</span>
                  )}
                </div>
              </div>

              <p className="dealer-desc">{dealer.description[locale]}</p>

              <dl className="dealer-meta">
                <div>
                  <dt>
                    <Icon name="mapPin" size={14} />
                    {dict.dealers.regionsLabel}
                  </dt>
                  <dd>{dealer.regions.map((region) => region[locale]).join(', ')}</dd>
                </div>
                <div>
                  <dt>
                    <Icon name="layers" size={14} />
                    {dict.dealers.categoriesLabel}
                  </dt>
                  <dd>
                    {dealer.categories
                      .map((categoryId) => findCategory(categoryId)?.title[locale])
                      .filter((title): title is string => title !== undefined)
                      .join(', ')}
                  </dd>
                </div>
              </dl>

              <div className="dealer-footer">
                <span className="dealer-offers">
                  <strong>{dealer.offersCount}</strong> {dict.dealers.offersLabel}
                </span>
                <div className="dealer-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => notify(dict.common.contactToast)}
                  >
                    <Icon name="phone" size={15} />
                    <span className="sr-only">{dict.common.call}: </span>
                    {dict.dealers.contactCta}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-label={`${dict.common.telegram}: ${dealer.name}`}
                    onClick={() => notify(dict.common.contactToast)}
                  >
                    <Icon name="send" size={15} />
                    {dict.common.telegram}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>

        <div className="section-cta">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => notify(dict.common.dealersToast)}
          >
            {dict.dealers.viewAll}
            <Icon name="arrowRight" size={17} />
          </button>
        </div>
      </div>
    </section>
  );
}
