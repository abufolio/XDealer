import { AdminCompanyDetailPage } from '../../../../src/features/admin';

interface AdminCompanyDetailRouteProps {
  readonly params: Promise<{ companyId: string }>;
}

export default async function AdminCompanyDetailRoute({
  params,
}: AdminCompanyDetailRouteProps) {
  const { companyId } = await params;
  return <AdminCompanyDetailPage companyId={companyId} />;
}
