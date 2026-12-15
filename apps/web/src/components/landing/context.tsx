'use client';

import { createContext, useContext } from 'react';
import type { CategoryId, Locale } from '../../features/landing/types';
import type { Dictionary } from '../../messages';

export interface LandingContextValue {
  locale: Locale;
  dict: Dictionary;
  setLocale: (locale: Locale) => void;
  notify: (message: string) => void;
  compareProductId: string;
  openComparison: (productId: string) => void;
  selectedCategory: CategoryId | null;
  selectCategory: (category: CategoryId | null) => void;
}

export const LandingContext = createContext<LandingContextValue | null>(null);

export function useLanding(): LandingContextValue {
  const value = useContext(LandingContext);
  if (value === null) {
    throw new Error('useLanding must be used inside LandingPage.');
  }
  return value;
}
