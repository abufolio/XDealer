'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { AppHeader } from '../../components/app/AppHeader';
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  LoadingIndicator,
  Pagination,
  Select,
  Skeleton,
} from '../../components/ui';
import type { ApiClient } from '../../lib/api/client';
import type { PaginationMeta } from '../../lib/api/contracts';
import { listOffers, type OfferView } from '../../lib/api/dealer-offers';
import { getCompany, type Company } from '../../lib/api/companies';
import { getLocalizedApiErrorMessage } from '../../lib/api/error-messages';
import { isApiError, ApiError } from '../../lib/api/errors';
import { formatMoney } from '../../lib/format/money';
import { formatDateTime } from '../../lib/format/datetime';
import { fillTemplate } from '../../messages';
import { useLocale } from '../../providers/LocaleProvider';
import { useSession } from '../../providers/SessionProvider';
import { useRequireSession } from '../auth/useRequireSession';
import { sellingUnitLabel, availabilityLabel, availabilityTone, freshnessLabel, freshnessTone } from '../store-search/labels';
import {
  buildDealerOfferPath,
  parseDealerOfferState,
  type DealerOfferListState,
} from './search-params';

export interface DealerOffersScreenProps {
  readonly companyId: string;
  readonly client?: ApiClient | undefined;
}

export function DealerOffersScreen({ companyId, client }: DealerOffersScreenProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryKey = searchParams.toString();
  const state = useMemo(() => parseDealerOfferState(new URLSearchParams(queryKey)), [queryKey]);
  const { locale, dict } = useLocale();
  const { session } = useSession();
  const authenticated = useRequireSession(buildDealerOfferPath(companyId, state));

  const [company, setCompany] = useState<Company | null>(null);
  const [offers, setOffers] = useState<readonly OfferView[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const requestIdRef = useRef(0);

  const hasSession = session.accessToken !== null;
  const stateKey = useMemo(() => JSON.stringify(state), [state]);

  useEffect(() => {
    if (!hasSession) {
      return;
    }
    const controller = new AbortController();
    void getCompany(companyId, { ...(client !== undefined ? { client } : {}), signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setCompany(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCompany(null);
      });
    return () => controller.abort();
  }, [client, companyId, hasSession]);

  useEffect(() => {
    if (!hasSession) {
      return;
    }
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setOffers([]);
    setMeta(null);

    listOffers(
      companyId,
      {
        page: state.page,
        limit: state.limit,
        status: state.status,
        availabilityStatus: state.availabilityStatus,
        productId: state.productId,
      },
      { ...(client !== undefined ? { client } : {}), signal: controller.signal },
    )
      .then((page) => {
        if (controller.signal.aborted || requestIdRef.current !== requestId) return;
        setOffers(page.data);
        setMeta(page.meta);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted || requestIdRef.current !== requestId) return;
        if (isApiError(caught)) {
          setError(caught);
          if (caught.status === 429 && caught.retryAfterSeconds !== null && caught.retryAfterSeconds > 0) {
            const current = Date.now();
            setNow(current);
            setCooldownUntil(current + caught.retryAfterSeconds * 1000);
          }
        } else {
          setError(new ApiError({ status: 0, code: 'NETWORK_ERROR', serverMessage: 'Network request failed.' }));
        }
      })
      .finally(() => {
        if (controller.signal.aborted || requestIdRef.current !== requestId) return;
        setLoading(false);
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, companyId, hasSession, stateKey, reloadToken]);

  useEffect(() => {
    if (cooldownUntil === null) return;
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= cooldownUntil) setCooldownUntil(null);
    }, 500);
    return () => window.clearInterval(interval);
  }, [cooldownUntil]);

  const cooldownRemaining =
    cooldownUntil !== null && cooldownUntil > now
      ? Math.max(1, Math.ceil((cooldownUntil - now) / 1000))
      : 0;

  const retry = useCallback(() => setReloadToken((value) => value + 1), []);

  function navigate(next: DealerOfferListState): void {
    const nextPath = buildDealerOfferPath(companyId, next);
    const currentPath = buildDealerOfferPath(companyId, state);
    if (nextPath === currentPath) return;
    router.push(nextPath);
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

  const status = error?.status ?? null;
  const isAccessDenied = status === 403;
  const isNotFound = status === 404;
  const localizedError = error !== null ? getLocalizedApiErrorMessage(error, locale) : dict.apiErrors.generic;
  const companyPending = company?.status === 'pending';
  const canManage = company !== null && (company.status === 'pending' || company.status === 'verified');

  const paginationLabels = {
    navigation: dict.pagination.navigation,
    previous: dict.pagination.previous,
    next: dict.pagination.next,
    page: (page: number, totalPages: number) => fillTemplate(dict.pagination.page, { page, totalPages }),
  };

  return (
    <div className="app-shell">
      <AppHeader client={client} showLogout />
      <main className="app-main">
        <div className="app-container">
          <div className="search-page-head">
            <div>
              <h1 className="app-title">{dict.dealer.listTitle}</h1>
              {company !== null && (
                <p className="app-description">
                  {company.name}
                </p>
              )}
            </div>
            <div className="app-actions">
              {canManage && (
                <Button onClick={() => router.push(`/dealer/${encodeURIComponent(companyId)}/offers/new`)}>
                  {dict.dealer.createTitle}
                </Button>
              )}
            </div>
          </div>

          {company !== null && companyPending && (
            <div className="app-notice-list">
              <Alert tone="warning">{dict.companies.pendingDealerNotice}</Alert>
            </div>
          )}

          <section className="app-card" aria-label={dict.dealer.listTitle}>
            <div className="offers-toolbar" style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <Field label={dict.dealer.statusLabel} className="search-sort">
                <Select
                  value={state.status ?? ''}
                  disabled={loading || cooldownRemaining > 0}
                  onChange={(event) => {
                    const value = event.target.value;
                    navigate({
                      ...state,
                      page: 1,
                      status: value === '' ? undefined : (value as 'active' | 'archived'),
                    });
                  }}
                >
                  <option value="">{dict.common.comingSoon === '' ? 'All' : 'All'}</option>
                  <option value="active">{dict.dealer.statusActive}</option>
                  <option value="archived">{dict.dealer.statusArchived}</option>
                </Select>
              </Field>
              <Field label={dict.offers.availabilityLabel} className="search-sort">
                <Select
                  value={state.availabilityStatus ?? ''}
                  disabled={loading || cooldownRemaining > 0}
                  onChange={(event) => {
                    const value = event.target.value;
                    navigate({
                      ...state,
                      page: 1,
                      availabilityStatus:
                        value === '' ? undefined : (value as 'in_stock' | 'out_of_stock'),
                    });
                  }}
                >
                  <option value="">All</option>
                  <option value="in_stock">{dict.offers.inStock}</option>
                  <option value="out_of_stock">{dict.offers.outOfStock}</option>
                </Select>
              </Field>
            </div>
          </section>

          {isAccessDenied && (
            <div className="app-notice-list">
              <ErrorState
                title={dict.permissions.deniedTitle}
                description={dict.permissions.offerManageDenied}
                action={
                  <Button variant="secondary" onClick={() => router.push('/select-company')}>
                    {dict.companies.chooseAnother}
                  </Button>
                }
              />
            </div>
          )}

          {isNotFound && (
            <div className="app-notice-list">
              <ErrorState
                title={dict.apiErrors.notFound}
                description={localizedError}
                action={<Button variant="secondary" onClick={retry}>{dict.common.retry}</Button>}
              />
            </div>
          )}

          {error !== null && !isAccessDenied && !isNotFound && (
            <div className="app-notice-list">
              <ErrorState
                title={dict.apiErrors.generic}
                description={localizedError}
                action={<Button variant="secondary" onClick={retry} disabled={loading || cooldownRemaining > 0}>{dict.common.retry}</Button>}
              />
            </div>
          )}

          {cooldownRemaining > 0 && (
            <p className="app-hint" role="status" style={{ marginTop: 12 }}>
              {fillTemplate(dict.storeSearch.retryAfter, { seconds: cooldownRemaining })}
            </p>
          )}

          {loading && error === null && (
            <div className="app-notice-list" aria-busy="true">
              <LoadingIndicator label={dict.loading.default} />
              <Skeleton height={120} />
              <Skeleton height={120} />
            </div>
          )}

          {!loading && error === null && offers.length === 0 && (
            <EmptyState title={dict.dealer.emptyTitle} description={dict.dealer.emptyDescription} />
          )}

          {!loading && error === null && offers.length > 0 && (
            <section className="search-results-section" aria-live="polite">
              <ul className="dealer-offer-list" style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 12 }}>
                {offers.map((offer) => (
                  <li key={offer.id}>
                    <article className="app-card">
                      <div className="workspace-header">
                        <div>
                          <h2 className="app-title" style={{ fontSize: '1.1rem' }}>{offer.productName}</h2>
                          <p className="app-description">
                            {offer.productDimension} · {offer.productBaseQuantity} {offer.productBaseUnit}
                          </p>
                        </div>
                        <div className="workspace-badges">
                          <Badge tone={offer.status === 'active' ? 'success' : 'neutral'}>
                            {offer.status === 'active' ? dict.dealer.statusActive : dict.dealer.statusArchived}
                          </Badge>
                          <Badge tone={availabilityTone(offer.availabilityStatus)}>
                            {availabilityLabel(dict, offer.availabilityStatus)}
                          </Badge>
                          <Badge tone={freshnessTone(offer.freshness)}>
                            {freshnessLabel(dict, offer.freshness)}
                          </Badge>
                        </div>
                      </div>
                      <dl className="workspace-facts">
                        <dt>{dict.offers.priceLabel}</dt>
                        <dd>{formatMoney(offer.price, locale, { currency: offer.currency })}</dd>
                        <dt>{dict.offers.normalizedPriceLabel}</dt>
                        <dd>{formatMoney(offer.normalizedPrice, locale, { currency: offer.currency, trimTrailingZeros: true })} / {offer.normalizedPriceBasis}</dd>
                        <dt>{dict.offers.sellingUnitLabel}</dt>
                        <dd>{sellingUnitLabel(dict, offer.sellingUnit)}</dd>
                        <dt>{dict.offers.packQuantityLabel}</dt>
                        <dd>{offer.packQuantity ?? '—'}</dd>
                        <dt>{dict.offers.minOrderLabel}</dt>
                        <dd>{offer.minOrderQty}</dd>
                        <dt>{dict.offers.priceValidUntilLabel}</dt>
                        <dd>{offer.priceValidUntil !== null ? offer.priceValidUntil : '—'}</dd>
                        <dt>{dict.offers.lastConfirmedLabel}</dt>
                        <dd>{formatDateTime(offer.lastConfirmedAt, locale)}</dd>
                      </dl>
                      <div className="app-actions" style={{ marginTop: 12 }}>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => router.push(`/dealer/${encodeURIComponent(companyId)}/offers/${encodeURIComponent(offer.id)}`)}
                        >
                          {dict.dealer.editTitle}
                        </Button>
                      </div>
                    </article>
                  </li>
                ))}
              </ul>
              {meta !== null && meta.totalPages > 1 && (
                <div style={{ marginTop: 18 }}>
                  <Pagination
                    page={meta.page}
                    totalPages={meta.totalPages}
                    onPageChange={(page) => navigate({ ...state, page })}
                    labels={paginationLabels}
                    disabled={loading || cooldownRemaining > 0}
                  />
                </div>
              )}
            </section>
          )}
        </div>
      </main>
    </div>
  );
}