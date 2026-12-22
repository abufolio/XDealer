'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

import { AppHeader } from '../../components/app/AppHeader';
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingIndicator,
  Skeleton,
} from '../../components/ui';
import type { ApiClient } from '../../lib/api/client';
import { listCompanies, type Company } from '../../lib/api/companies';
import { getLocalizedApiErrorMessage } from '../../lib/api/error-messages';
import { isApiError } from '../../lib/api/errors';
import { fillTemplate } from '../../messages';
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

const COMPANY_PAGE_LIMIT = 100;

export interface SelectCompanyProps {
  readonly client?: ApiClient | undefined;
}

export function SelectCompany({ client }: SelectCompanyProps) {
  const router = useRouter();
  const { locale, dict } = useLocale();
  const { session } = useSession();
  const authenticated = useRequireSession('/select-company');

  const [companies, setCompanies] = useState<readonly Company[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadCompanies = useCallback(
    async (signal?: AbortSignal): Promise<void> => {
      setLoading(true);
      setError(null);
      try {
        const page = await listCompanies(
          { page: 1, limit: COMPANY_PAGE_LIMIT },
          { ...(client !== undefined ? { client } : {}), signal },
        );
        if (signal?.aborted === true) {
          return;
        }
        setCompanies(page.data);
      } catch (caught) {
        if (signal?.aborted === true) {
          return;
        }
        if (isApiError(caught) && caught.code === 'ABORTED') {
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
    [client, dict.apiErrors.generic, locale],
  );

  const hasSession = session.accessToken !== null;
  useEffect(() => {
    if (!hasSession) {
      return;
    }
    const controller = new AbortController();
    void loadCompanies(controller.signal);
    return () => controller.abort();
  }, [hasSession, loadCompanies]);

  function selectCompany(company: Company): void {
    const encoded = encodeURIComponent(company.id);
    if (company.type === 'store') {
      router.push(`/store/${encoded}`);
      return;
    }
    if (company.type === 'dealer') {
      router.push(`/dealer/${encoded}`);
      return;
    }
    // Distributor workflows are not supported in this milestone.
  }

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

  return (
    <div className="app-shell">
      <AppHeader client={client} showLogout />
      <main className="app-main">
        <div className="app-container">
          <h1 className="app-title">{dict.companies.selectTitle}</h1>
          <p className="app-description">{dict.companies.selectDescription}</p>

          <div className="app-notice-list">
            <Alert tone="info">{dict.companies.membershipNotice}</Alert>
          </div>

          {loading && companies === null && (
            <div className="app-notice-list" aria-busy="true">
              <LoadingIndicator label={dict.companies.loading} />
              <Skeleton height={96} />
              <Skeleton height={96} />
            </div>
          )}

          {!loading && error !== null && (
            <div className="app-notice-list">
              <ErrorState
                title={dict.companies.errorTitle}
                description={error}
                action={
                  <Button variant="secondary" onClick={() => void loadCompanies()}>
                    {dict.common.retry}
                  </Button>
                }
              />
            </div>
          )}

          {!loading && error === null && companies !== null && companies.length === 0 && (
            <div className="app-notice-list">
              <EmptyState
                title={dict.companies.emptyTitle}
                description={dict.companies.emptyDescription}
              />
            </div>
          )}

          {companies !== null && companies.length > 0 && (
            <div className="company-list">
              {companies.map((company) => {
                const blockReason = companyStatusBlockReason(dict, company.status);
                const unsupported = company.type === 'distributor';
                const selectable = !unsupported && blockReason === null;
                const isStore = company.type === 'store';
                const regionMissing = isStore && company.regionId === null;
                return (
                  <article key={company.id} className="company-card">
                    <div className="company-card-head">
                      <h2 className="company-card-title">{company.name}</h2>
                      <div className="company-badges">
                        <Badge tone={companyTypeTone(company.type)}>
                          {companyTypeLabel(dict, company.type)}
                        </Badge>
                        <Badge tone={companyStatusTone(company.status)}>
                          {companyStatusLabel(dict, company.status)}
                        </Badge>
                      </div>
                    </div>

                    {isStore && (
                      <div className="company-badges">
                        <Badge tone={regionMissing ? 'warning' : 'success'}>
                          {regionMissing
                            ? dict.companies.regionMissingBadge
                            : dict.companies.regionAvailable}
                        </Badge>
                      </div>
                    )}

                    {regionMissing && (
                      <Alert tone="warning">{dict.companies.regionMissingWarning}</Alert>
                    )}

                    {company.type === 'dealer' && company.status === 'pending' && (
                      <Alert tone="warning">{dict.companies.pendingDealerNotice}</Alert>
                    )}

                    {company.type === 'store' && company.status === 'pending' && (
                      <Alert tone="warning">{dict.companies.pendingNotice}</Alert>
                    )}

                    {blockReason !== null && (
                      <Alert tone="warning">{blockReason}</Alert>
                    )}

                    {unsupported && (
                      <Alert tone="info">
                        {dict.companies.unsupportedDistributor}{' '}
                        {dict.companies.distributorDisabledHint}
                      </Alert>
                    )}

                    <div className="company-card-actions">
                      <Button
                        fullWidth
                        disabled={!selectable}
                        aria-label={fillTemplate(dict.companies.selectCompanyAria, {
                          name: company.name,
                        })}
                        onClick={() => selectCompany(company)}
                      >
                        {dict.companies.selectAction}
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
