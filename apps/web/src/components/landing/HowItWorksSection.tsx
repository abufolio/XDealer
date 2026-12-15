'use client';

import { useState } from 'react';
import { useLanding } from './context';
import { Icon } from './Icon';

type Audience = 'store' | 'dealer';

export function HowItWorksSection() {
  const { dict } = useLanding();
  const [audience, setAudience] = useState<Audience>('store');
  const steps = audience === 'store' ? dict.howItWorks.storeSteps : dict.howItWorks.dealerSteps;

  return (
    <section id="haqida" className="section how-section">
      <div className="container">
        <div className="section-head">
          <span className="eyebrow">{dict.howItWorks.eyebrow}</span>
          <h2 className="section-title">{dict.howItWorks.title}</h2>
          <p className="section-subtitle">{dict.howItWorks.subtitle}</p>
        </div>

        <div
          className="how-tabs"
          role="tablist"
          aria-label={dict.howItWorks.title}
          onKeyDown={(event) => {
            if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
              event.preventDefault();
              const next: Audience = audience === 'store' ? 'dealer' : 'store';
              setAudience(next);
              document.getElementById(`how-tab-${next}`)?.focus();
            }
          }}
        >
          <button
            type="button"
            role="tab"
            id="how-tab-store"
            aria-selected={audience === 'store'}
            aria-controls="how-panel"
            className={audience === 'store' ? 'how-tab is-active' : 'how-tab'}
            onClick={() => setAudience('store')}
          >
            <Icon name="store" size={18} />
            {dict.howItWorks.storeTab}
          </button>
          <button
            type="button"
            role="tab"
            id="how-tab-dealer"
            aria-selected={audience === 'dealer'}
            aria-controls="how-panel"
            className={audience === 'dealer' ? 'how-tab is-active' : 'how-tab'}
            onClick={() => setAudience('dealer')}
          >
            <Icon name="users" size={18} />
            {dict.howItWorks.dealerTab}
          </button>
        </div>

        <ol id="how-panel" role="tabpanel" aria-labelledby={`how-tab-${audience}`} className="steps-grid">
          {steps.map((step, index) => (
            <li key={step.title} className="step-card">
              <span className="step-num">{String(index + 1).padStart(2, '0')}</span>
              <h3 className="step-title">{step.title}</h3>
              <p className="step-text">{step.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
