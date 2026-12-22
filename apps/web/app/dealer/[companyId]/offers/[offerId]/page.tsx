import { DealerOfferDetailScreen } from '../../../../../src/features/dealer-offers/DealerOfferDetailScreen';

interface DealerOfferDetailPageProps {
  readonly params: Promise<{ companyId: string; offerId: string }>;
}

export default async function DealerOfferDetailPage({ params }: DealerOfferDetailPageProps) {
  const { companyId, offerId } = await params;
  return <DealerOfferDetailScreen companyId={companyId} offerId={offerId} />;
}