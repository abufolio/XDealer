'use client';

import { useLanding } from './context';
import { Icon } from './Icon';

export function DealerCTASection() {
  const { dict, notify } = useLanding();

  return (
    <section id="dilerlar-uchun" className="section dealer-cta-section">
      <div className="container">
        <div className="dealer-cta-panel">
          <div className="dealer-cta-content">
            <span className="eyebrow eyebrow-light">{dict.dealerCta.eyebrow}</span>
            <h2 className="dealer-cta-title">{dict.dealerCta.title}</h2>
            <p className="dealer-cta-desc">{dict.dealerCta.description}</p>
            <div className="dealer-cta-actions">
              <button
                type="button"
                className="btn btn-light btn-lg"
                onClick={() => notify(dict.common.registerToast)}
              >
                {dict.dealerCta.cta}
                <Icon name="arrowRight" size={18} />
              </button>
            </div>
            <p className="dealer-cta-note">{dict.dealerCta.note}</p>
          </div>

          <ul className="dealer-highlights">
            {dict.dealerCta.highlights.map((item) => (
              <li key={item} className="dealer-highlight">
                <span className="dealer-highlight-icon">
                  <Icon name="check" size={15} />
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
