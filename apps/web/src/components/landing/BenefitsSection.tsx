'use client';

import type { IconName } from './Icon';
import { useLanding } from './context';
import { Icon } from './Icon';

const BENEFIT_ICONS: IconName[] = ['layers', 'compare', 'refresh', 'shield', 'map', 'message'];

export function BenefitsSection() {
  const { dict } = useLanding();

  return (
    <section id="afzalliklar" className="section benefits-section">
      <div className="container">
        <div className="section-head">
          <span className="eyebrow">{dict.benefits.eyebrow}</span>
          <h2 className="section-title">{dict.benefits.title}</h2>
          <p className="section-subtitle">{dict.benefits.subtitle}</p>
        </div>

        <ul className="benefit-grid">
          {dict.benefits.items.map((item, index) => (
            <li key={item.title} className="benefit-card">
              <span className="benefit-icon">
                <Icon name={BENEFIT_ICONS[index] ?? 'check'} size={22} />
              </span>
              <h3 className="benefit-title">{item.title}</h3>
              <p className="benefit-text">{item.text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
