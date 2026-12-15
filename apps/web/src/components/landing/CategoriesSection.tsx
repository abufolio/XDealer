'use client';

import { DEMO_CATEGORIES, DEMO_PRODUCTS } from '../../features/landing/data';
import { fillTemplate } from '../../messages';
import { useLanding } from './context';
import { Icon } from './Icon';

export function CategoriesSection() {
  const { dict, locale, selectedCategory, selectCategory } = useLanding();

  return (
    <section id="kategoriyalar" className="section categories-section">
      <div className="container">
        <div className="section-head">
          <span className="eyebrow">{dict.categories.eyebrow}</span>
          <h2 className="section-title">{dict.categories.title}</h2>
          <p className="section-subtitle">{dict.categories.subtitle}</p>
        </div>

        <div className="category-index">
          {DEMO_CATEGORIES.map((category, index) => {
            const active = selectedCategory === category.id;
            const title = category.title[locale];
            return (
              <button
                key={category.id}
                type="button"
                className={active ? 'category-item is-active' : 'category-item'}
                aria-pressed={active}
                aria-label={dict.categories.cardAction.replace('{name}', title)}
                onClick={() => selectCategory(active ? null : category.id)}
              >
                <span className="category-index-num">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span className="category-icon">
                  <Icon name={category.icon} size={22} />
                </span>
                <span className="category-copy">
                  <span className="category-title">{title}</span>
                  <span className="category-desc">{category.description[locale]}</span>
                </span>
                <span className="category-arrow" aria-hidden="true">
                  <Icon name="arrowRight" size={18} />
                </span>
              </button>
            );
          })}

          <button
            type="button"
            className="category-item category-item-all"
            onClick={() => selectCategory(null)}
          >
            <span className="category-index-num">
              {String(DEMO_CATEGORIES.length + 1).padStart(2, '0')}
            </span>
            <span className="category-copy">
              <span className="category-title">{dict.products.viewAll}</span>
              <span className="category-desc">
                {fillTemplate(dict.categories.allHint, { count: DEMO_PRODUCTS.length })}
              </span>
            </span>
            <span className="category-arrow" aria-hidden="true">
              <Icon name="arrowRight" size={18} />
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}
