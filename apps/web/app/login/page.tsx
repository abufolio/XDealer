import { LoginFlow } from '../../src/features/auth/LoginFlow';

interface LoginPageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const returnTo = typeof params['returnTo'] === 'string' ? params['returnTo'] : null;
  const reason = typeof params['reason'] === 'string' ? params['reason'] : null;
  return <LoginFlow initialReturnTo={returnTo} initialReason={reason} />;
}
