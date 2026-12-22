import { Suspense } from 'react';

import { StoreSearchScreen } from '../../../../src/features/store-search/StoreSearchScreen';

interface StoreSearchPageProps {
  readonly params: Promise<{ companyId: string }>;
}

export default async function StoreSearchPage({ params }: StoreSearchPageProps) {
  const { companyId } = await params;
  return (
    <Suspense fallback={<div className="app-shell" aria-busy="true" />}>
      <StoreSearchScreen companyId={companyId} />
    </Suspense>
  );
}
