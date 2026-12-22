import { DealerOffersScreen } from '../../../../src/features/dealer-offers/DealerOffersScreen';

interface DealerOffersPageProps {
  readonly params: Promise<{ companyId: string }>;
}

export default async function DealerOffersPage({ params }: DealerOffersPageProps) {
  const { companyId } = await params;
  return <DealerOffersScreen companyId={companyId} />;
}