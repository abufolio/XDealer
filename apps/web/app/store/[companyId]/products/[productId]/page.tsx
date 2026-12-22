import { Suspense } from 'react';

import { ProductOffersScreen } from '../../../../../src/features/store-search/ProductOffersScreen';

interface StoreProductOffersPageProps {
  readonly params: Promise<{ companyId: string; productId: string }>;
}

export default async function StoreProductOffersPage({
  params,
}: StoreProductOffersPageProps) {
  const { companyId, productId } = await params;
  return (
    <Suspense fallback={<div className="app-shell" aria-busy="true" />}>
      <ProductOffersScreen companyId={companyId} productId={productId} />
    </Suspense>
  );
}
