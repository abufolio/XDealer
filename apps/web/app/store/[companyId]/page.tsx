import { CompanyWorkspace } from '../../../src/features/companies/CompanyWorkspace';

interface StoreWorkspacePageProps {
  readonly params: Promise<{ companyId: string }>;
}

export default async function StoreWorkspacePage({ params }: StoreWorkspacePageProps) {
  const { companyId } = await params;
  return <CompanyWorkspace kind="store" companyId={companyId} />;
}
