'use client';

import { useLanding } from './context';
import { Icon } from './Icon';

export function FinalCTASection() {
  const { dict, selectCategory, notify } = useLanding();

  return (
    <section id="aloqa" className="section final-cta-section">
      <div className="container">
        <div className="final-cta-panel">
          <h2 className="final-cta-title">{dict.finalCta.title}</h2>
          <div className="final-cta-side">
            <p className="final-cta-desc">{dict.finalCta.description}</p>
            <div className="final-cta-actions">
              <button
                type="button"
                className="btn btn-copper btn-lg"
                onClick={() => selectCategory(null)}
              >
                {dict.finalCta.primary}
                <Icon name="arrowRight" size={18} />
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-lg"
                onClick={() => notify(dict.common.contactToast)}
              >
                {dict.finalCta.secondary}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
