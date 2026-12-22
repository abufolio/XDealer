import type { BadgeTone } from '../../components/ui';
import type { Dictionary } from '../../messages';

export function dimensionLabel(dict: Dictionary, dimension: string): string {
  switch (dimension) {
    case 'count':
      return dict.storeSearch.dimensionCount;
    case 'mass':
      return dict.storeSearch.dimensionMass;
    case 'volume':
      return dict.storeSearch.dimensionVolume;
    default:
      return dict.storeSearch.dimensionLabel;
  }
}

export function baseUnitLabel(dict: Dictionary, unit: string): string {
  switch (unit) {
    case 'piece':
      return dict.storeSearch.baseUnitPiece;
    case 'gram':
      return dict.storeSearch.baseUnitGram;
    case 'milliliter':
      return dict.storeSearch.baseUnitMilliliter;
    default:
      return unit;
  }
}

export function sellingUnitLabel(dict: Dictionary, unit: string): string {
  switch (unit) {
    case 'piece':
      return dict.offers.unitPiece;
    case 'box':
      return dict.offers.unitBox;
    default:
      return unit;
  }
}

export function basisLabel(dict: Dictionary, basis: string): string {
  switch (basis) {
    case 'per_piece':
      return dict.storeSearch.basisPerPiece;
    case 'per_kg':
      return dict.storeSearch.basisPerKg;
    case 'per_liter':
      return dict.storeSearch.basisPerLiter;
    default:
      return dict.storeSearch.basisUnknown;
  }
}

export function availabilityLabel(dict: Dictionary, status: string): string {
  switch (status) {
    case 'in_stock':
      return dict.offers.inStock;
    case 'out_of_stock':
      return dict.offers.outOfStock;
    default:
      return dict.storeSearch.notSpecified;
  }
}

export function availabilityTone(status: string): BadgeTone {
  if (status === 'in_stock') {
    return 'success';
  }
  if (status === 'out_of_stock') {
    return 'warning';
  }
  return 'neutral';
}

export function freshnessLabel(dict: Dictionary, freshness: string): string {
  switch (freshness) {
    case 'fresh':
      return dict.offers.freshnessFresh;
    case 'update_recommended':
      return dict.offers.freshnessUpdateRecommended;
    case 'stale':
      return dict.offers.freshnessStale;
    case 'excluded':
      return dict.offers.freshnessExcluded;
    default:
      return dict.offers.freshnessLabel;
  }
}

export function freshnessTone(freshness: string): BadgeTone {
  switch (freshness) {
    case 'fresh':
      return 'success';
    case 'update_recommended':
      return 'warning';
    case 'stale':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function isOutOfStock(status: string): boolean {
  return status === 'out_of_stock';
}
