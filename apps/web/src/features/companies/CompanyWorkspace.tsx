'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

import { AppHeader } from '../../components/app/AppHeader';
import {
  Alert,
  Badge,
  Button,
  ErrorState,
  LoadingIndicator,
  Skeleton,
} from '../../components/ui';
import type { ApiClient } from '../../lib/api/client';
import { getCompany, listCompanies, type Company } from '../../lib/api/companies';
import { getLocalizedApiErrorMessage } from '../../lib/api/error-messages';
import { isApiError } from '../../lib/api/errors';
import { useLocale } from '../../providers/LocaleProvider';
import { useSession } from '../../providers/SessionProvider';
import { useRequireSession } from '../auth/useRequireSession';
import {
  companyStatusBlockReason,
  companyStatusLabel,
  companyStatusTone,
  companyTypeLabel,
  companyTypeTone,
} from './labels';

export type WorkspaceKind = 'store' | 'dealer';

export interface CompanyWorkspaceProps {
  readonly companyId: string;
  readonly kind: WorkspaceKind;
  readonly client?: ApiClient | undefined;
}

export function CompanyWorkspace({
  companyId,
  kind,
  client,
}: CompanyWorkspaceProps) {
  const router = useRouter();
  const { locale, dict } = useLocale();
  const { session } = useSession();
  const returnTo = `/${kind}/${encodeURIComponent(companyId)}`;
  const authenticated = useRequireSession(returnTo);

  const [company, setCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accessLost, setAccessLost] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);

  const loadCompany = useCallback(
    async (signal?: AbortSignal): Promise<void> => {
      setLoading(true);
      setError(null);
      setAccessLost(false);
      setRefreshFailed(false);
      try {
        const result = await getCompany(companyId, {
          ...(client !== undefined ? { client } : {}),
          signal,
        });
        if (signal?.aborted === true) {
          return;
        }
        setCompany(result);
      } catch (caught) {
        if (signal?.aborted === true) {
          return;
        }
        if (isApiError(caught) && caught.status === 403) {
          setCompany(null);
          setAccessLost(true);
          // Refresh the company list without switching the user's explicit
          // selection. The user must choose another company or log out.
          try {
            await listCompanies(
              { page: 1, limit: 100 },
              client !== undefined ? { client } : undefined,
            );
          } catch {
            setRefreshFailed(true);
          }
          return;
        }
        setError(
          isApiError(caught)
            ? getLocalizedApiErrorMessage(caught, locale)
            : dict.apiErrors.generic,
        );
      } finally {
        if (signal?.aborted !== true) {
          setLoading(false);
        }
      }
    },
    [client, companyId, dict.apiErrors.generic, locale],
  );

  const hasSession = session.accessToken !== null;
  useEffect(() => {
    if (!hasSession) {
      return;
    }
    const controller = new AbortController();
    void loadCompany(controller.signal);
    return () => controller.abort();
  }, [hasSession, loadCompany]);

  if (!authenticated) {
    return (
      <div className="app-shell">
        <AppHeader client={client} />
        <main className="app-main">
          <div className="app-container app-narrow">
            <LoadingIndicator label={dict.loading.default} />
          </div>
        </main>
      </div>
    );
  }

  const title = kind === 'store' ? dict.workspace.storeTitle : dict.workspace.dealerTitle;
  const nextMilestone =
    kind === 'store' ? dict.workspace.nextMilestoneStore : dict.workspace.nextMilestoneDealer;
  const wrongType =
    company === null
      ? null
      : company.type === 'distributor'
        ? dict.workspace.unsupportedDistributor
        : kind === 'store' && company.type !== 'store'
          ? dict.workspace.wrongTypeStore
          : kind === 'dealer' && company.type !== 'dealer'
            ? dict.workspace.wrongTypeDealer
            : null;

  return (
    <div className="app-shell">
      <AppHeader client={client} showLogout />
      <main className="app-main">
        <div className="app-container">
          <section className="app-card" aria-labelledby="workspace-title">
            <div className="workspace-header">
              <div>
                <h1 id="workspace-title" className="app-title">
                  {title}
                </h1>
              </div>
              {company !== null && (
                <div className="workspace-badges">
                  <Badge tone={companyTypeTone(company.type)}>
                    {companyTypeLabel(dict, company.type)}
                  </Badge>
                  <Badge tone={companyStatusTone(company.status)}>
                    {companyStatusLabel(dict, company.status)}
                  </Badge>
                </div>
              )}
            </div>

            {loading && company === null && !accessLost && (
              <div className="app-notice-list" aria-busy="true">
                <LoadingIndicator label={dict.workspace.loading} />
                <Skeleton height={80} />
              </div>
            )}

            {!loading && accessLost && (
              <div className="app-notice-list">
                <Alert tone="danger" title={dict.companies.accessLostTitle}>
                  <p>{dict.companies.accessLostDescription}</p>
                  {refreshFailed && <p>{dict.apiErrors.generic}</p>}
                </Alert>
                <div className="app-actions">
                  <Button
                    variant="secondary"
                    onClick={() => router.push('/select-company')}
                  >
                    {dict.companies.chooseAnother}
                  </Button>
                </div>
              </div>
            )}

            {!loading && !accessLost && error !== null && (
              <div className="app-notice-list">
                <ErrorState
                  title={dict.workspace.errorTitle}
                  description={error}
                  action={
                    <Button variant="secondary" onClick={() => void loadCompany()}>
                      {dict.common.retry}
                    </Button>
                  }
                />
              </div>
            )}

            {!loading && !accessLost && error === null && company !== null && wrongType !== null && (
              <div className="app-notice-list">
                <Alert tone="warning">{wrongType}</Alert>
                <div className="app-actions">
                  <Button
                    variant="secondary"
                    onClick={() => router.push('/select-company')}
                  >
                    {dict.workspace.backToCompanies}
                  </Button>
                </div>
              </div>
            )}

            {!loading && !accessLost && error === null && company !== null && wrongType === null && (
              <>
                <dl className="workspace-facts">
                  <dt>{dict.workspace.companyLabel}</dt>
                  <dd>{company.name}</dd>
                  <dt>{dict.workspace.typeLabel}</dt>
                  <dd>{companyTypeLabel(dict, company.type)}</dd>
                  <dt>{dict.workspace.statusLabel}</dt>
                  <dd>{companyStatusLabel(dict, company.status)}</dd>
                  <dt>{dict.workspace.regionLabel}</dt>
                  <dd>
                    {company.type === 'store' && company.regionId === null
                      ? dict.companies.regionMissingBadge
                      : dict.workspace.regionConfigured}
                  </dd>
                </dl>

                <div className="app-notice-list">
                  {company.type === 'store' && company.regionId === null && (
                    <Alert tone="warning">{dict.workspace.regionMissing}</Alert>
                  )}
                  {company.type === 'dealer' && company.status === 'pending' && (
                    <Alert tone="warning">{dict.workspace.dealerPending}</Alert>
                  )}
                  {company.type === 'store' && company.status === 'pending' && (
                    <Alert tone="warning">{dict.companies.pendingNotice}</Alert>
                  )}
                  {companyStatusBlockReason(dict, company.status) !== null && (
                    <Alert tone="warning">
                      {companyStatusBlockReason(dict, company.status)}
                    </Alert>
                  )}
                  <Alert tone="info">{nextMilestone}</Alert>
                  <p className="app-hint">{dict.workspace.noDemoData}</p>
                </div>

                <div className="app-actions" style={{ marginTop: 20 }}>
                  {kind === 'store' && company.type === 'store' && (
                    <Button
                      onClick={() =>
                        router.push(`/store/${encodeURIComponent(company.id)}/search`)
                      }
                    >
                      {dict.workspace.openSearch}
                    </Button>
                  )}
                  {kind === 'dealer' && company.type === 'dealer' && (
                    <Button
                      onClick={() =>
                        router.push(`/dealer/${encodeURIComponent(company.id)}/offers`)
                      }
                    >
                      {dict.dealer.listTitle}
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    onClick={() => router.push('/select-company')}
                  >
                    {dict.workspace.backToCompanies}
                  </Button>
                </div>
              </>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
