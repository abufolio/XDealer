import { DealerOfferCreateScreen } from '../../../../../src/features/dealer-offers/DealerOfferCreateScreen';

interface DealerOfferCreatePageProps {
  readonly params: Promise<{ companyId: string }>;
}

export default async function DealerOfferCreatePage({ params }: DealerOfferCreatePageProps) {
  const { companyId } = await params;
  return <DealerOfferCreateScreen companyId={companyId} />;
}