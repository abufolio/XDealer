'use client';

import type { StoreSearchProductView } from '../../lib/api/store-search';
import { ProductResultCard } from './ProductResultCard';

export interface ProductResultsProps {
  readonly products: readonly StoreSearchProductView[];
  readonly companyId: string;
  readonly onOpen: (productId: string) => void;
}

export function ProductResults({ products, companyId, onOpen }: ProductResultsProps) {
  return (
    <ul className="product-results">
      {products.map((product) => (
        <li key={product.id}>
          <ProductResultCard product={product} companyId={companyId} onOpen={onOpen} />
        </li>
      ))}
    </ul>
  );
}
