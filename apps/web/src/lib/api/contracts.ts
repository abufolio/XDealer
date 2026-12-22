/**
 * Wire contracts shared by the frontend API modules.
 *
 * These types mirror the implemented backend controllers and DTOs. Price
 * values remain decimal strings. The backend owns all price calculations,
 * eligibility, freshness, and authorization decisions.
 */

export interface PaginationMeta {
  readonly page: number;
  readonly limit: number;
  readonly total: number;
  readonly totalPages: number;
}

export interface DataEnvelope<T> {
  readonly data: T;
}

export interface PageEnvelope<T> {
  readonly data: readonly T[];
  readonly meta: PaginationMeta;
}

export type CompanyType = 'store' | 'dealer' | 'distributor';

export type CompanyStatus = 'pending' | 'verified' | 'rejected' | 'suspended' | 'inactive';

export type ProductDimension = 'count' | 'mass' | 'volume';

export type ProductBaseUnit = 'piece' | 'gram' | 'milliliter';

export type SellingUnit = 'piece' | 'box';

export type AvailabilityStatus = 'in_stock' | 'out_of_stock';

export type OfferStatus = 'active' | 'archived';

export type OfferFreshness = 'fresh' | 'update_recommended' | 'stale' | 'excluded';

export type ContactChannel = 'phone' | 'telegram';
