'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEMO_PRODUCTS } from '../../features/landing/data';
import type { CategoryId } from '../../features/landing/types';
import { useLocale } from '../../providers/LocaleProvider';
import { BenefitsSection } from './BenefitsSection';
import { CategoriesSection } from './CategoriesSection';
import { LandingContext, type LandingContextValue } from './context';
import { DealerCTASection } from './DealerCTASection';
import { DealersSection } from './DealersSection';
import { FinalCTASection } from './FinalCTASection';
import { Footer } from './Footer';
import { HeroSection } from './HeroSection';
import { HowItWorksSection } from './HowItWorksSection';
import { Navbar } from './Navbar';
import { PopularProductsSection } from './PopularProductsSection';
import { PriceComparisonSection } from './PriceComparisonSection';
import { PromotionsSection } from './PromotionsSection';

const DEFAULT_COMPARE_PRODUCT_ID = 'coca-cola-15';

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export default function LandingPage() {
  const { locale, dict, setLocale } = useLocale();
  const [compareProductId, setCompareProductId] = useState(DEFAULT_COMPARE_PRODUCT_ID);
  const [selectedCategory, setSelectedCategory] = useState<CategoryId | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimer.current !== null) {
        window.clearTimeout(toastTimer.current);
      }
    };
  }, []);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current !== null) {
      window.clearTimeout(toastTimer.current);
    }
    toastTimer.current = window.setTimeout(() => {
      setToast(null);
      toastTimer.current = null;
    }, 3200);
  }, []);

  const scrollToSection = useCallback((id: string) => {
    const target = document.getElementById(id);
    if (!target) {
      return;
    }
    target.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'start',
    });
  }, []);

  const openComparison = useCallback(
    (productId: string) => {
      setCompareProductId(productId);
      window.requestAnimationFrame(() => scrollToSection('solishtirish'));
    },
    [scrollToSection],
  );

  const selectCategory = useCallback(
    (category: CategoryId | null) => {
      setSelectedCategory(category);
      window.requestAnimationFrame(() => scrollToSection('katalog'));
    },
    [scrollToSection],
  );

  const contextValue = useMemo<LandingContextValue>(
    () => ({
      locale,
      dict,
      setLocale,
      notify,
      compareProductId,
      openComparison,
      selectedCategory,
      selectCategory,
    }),
    [
      locale,
      dict,
      setLocale,
      notify,
      compareProductId,
      openComparison,
      selectedCategory,
      selectCategory,
    ],
  );

  // Keep the comparison section on a product that actually has demo offers.
  useEffect(() => {
    const known = DEMO_PRODUCTS.some((product) => product.id === compareProductId);
    if (!known) {
      setCompareProductId(DEFAULT_COMPARE_PRODUCT_ID);
    }
  }, [compareProductId]);

  return (
    <LandingContext.Provider value={contextValue}>
      <a href="#main-content" className="skip-link">
        {dict.skipToContent}
      </a>
      <Navbar />
      <main id="main-content">
        <HeroSection />
        <CategoriesSection />
        <PopularProductsSection />
        <PriceComparisonSection />
        <PromotionsSection />
        <DealersSection />
        <HowItWorksSection />
        <BenefitsSection />
        <DealerCTASection />
        <FinalCTASection />
      </main>
      <Footer />

      {toast !== null && (
        <div className="toast" role="status" aria-live="polite">
          <span>{toast}</span>
          <button
            type="button"
            className="toast-close"
            aria-label={dict.common.toastClose}
            onClick={() => setToast(null)}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12" />
              <path d="M18 6L6 18" />
            </svg>
          </button>
        </div>
      )}
    </LandingContext.Provider>
  );
}
