import { CompanyWorkspace } from '../../../src/features/companies/CompanyWorkspace';

interface DealerWorkspacePageProps {
  readonly params: Promise<{ companyId: string }>;
}

export default async function DealerWorkspacePage({ params }: DealerWorkspacePageProps) {
  const { companyId } = await params;
  return <CompanyWorkspace kind="dealer" companyId={companyId} />;
}
