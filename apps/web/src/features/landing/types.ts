export type { Locale } from '../../lib/locale/types';

export interface LocalizedText {
  uz: string;
  ru: string;
}

export type CategoryId =
  | 'food'
  | 'drinks'
  | 'sweets'
  | 'snacks'
  | 'household'
  | 'hygiene'
  | 'kids';

export type CategoryIconName =
  | 'basket'
  | 'cup'
  | 'candy'
  | 'snack'
  | 'spray'
  | 'droplet'
  | 'baby';

export type ProductVisualShape = 'bottle' | 'bag' | 'box' | 'bar' | 'pack';

export type FreshnessState = 'fresh' | 'update' | 'stale';

export interface DemoCategory {
  id: CategoryId;
  icon: CategoryIconName;
  title: LocalizedText;
  description: LocalizedText;
}

export interface DemoProductVisual {
  shape: ProductVisualShape;
  accent: string;
  label: string;
}

export interface DemoProduct {
  id: string;
  name: string;
  brand: string;
  category: CategoryId;
  size: string;
  packaging: LocalizedText;
  barcode: string;
  visual: DemoProductVisual;
  lowestPrice: number;
  dealerCount: number;
  updatedDaysAgo: number;
  popular: boolean;
}

export interface DemoDealer {
  id: string;
  name: string;
  initials: string;
  tone: 'blue' | 'teal' | 'indigo' | 'slate';
  verified: boolean;
  description: LocalizedText;
  regions: LocalizedText[];
  categories: CategoryId[];
  offersCount: number;
}

export interface DemoOffer {
  id: string;
  productId: string;
  dealerId: string;
  price: number;
  /** Display unit for the price. Only offers with the same unitKey are compared. */
  unit: LocalizedText;
  unitKey: string;
  minOrder: LocalizedText;
  region: LocalizedText;
  updatedDaysAgo: number;
}

export interface DemoPromotion {
  id: string;
  productId: string;
  dealerId: string;
  oldPrice: number;
  promoPrice: number;
  discountPercent: number;
  validUntilIso: string;
}
