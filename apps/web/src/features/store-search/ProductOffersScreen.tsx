'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { AppHeader } from '../../components/app/AppHeader';
import {
  Alert,
  Button,
  ErrorState,
  Field,
  LoadingIndicator,
  Pagination,
  Select,
  Skeleton,
} from '../../components/ui';
import type { ApiClient } from '../../lib/api/client';
import type { PaginationMeta } from '../../lib/api/contracts';
import { getLocalizedApiErrorMessage } from '../../lib/api/error-messages';
import { isApiError, type ApiError } from '../../lib/api/errors';
import {
  listProductOffers,
  type StoreProductOffersData,
} from '../../lib/api/store-search';
import { formatDecimalString } from '../../lib/format/money';
import { fillTemplate } from '../../messages';
import { useLocale } from '../../providers/LocaleProvider';
import { useSession } from '../../providers/SessionProvider';
import { useRequireSession } from '../auth/useRequireSession';
import { ComparisonBasisLabel } from './ComparisonBasisLabel';
import { OfferComparisonList } from './OfferComparisonList';
import { baseUnitLabel, dimensionLabel } from './labels';
import {
  buildOfferPath,
  parseOfferState,
  type OfferListState,
  type OfferSort,
} from './search-params';

export interface ProductOffersScreenProps {
  readonly companyId: string;
  readonly productId: string;
  readonly client?: ApiClient | undefined;
}

export function ProductOffersScreen({
  companyId,
  productId,
  client,
}: ProductOffersScreenProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryKey = searchParams.toString();
  const offerState = useMemo(
    () => parseOfferState(new URLSearchParams(queryKey)),
    [queryKey],
  );
  const { locale, dict } = useLocale();
  const { session } = useSession();
  const authenticated = useRequireSession(buildOfferPath(companyId, productId, offerState));

  const [data, setData] = useState<StoreProductOffersData | null>(null);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const requestIdRef = useRef(0);

  const hasSession = session.accessToken !== null;
  const offerStateKey = useMemo(() => JSON.stringify(offerState), [offerState]);

  useEffect(() => {
    if (!hasSession) {
      return;
    }
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setData(null);
    setMeta(null);

    listProductOffers(
      companyId,
      productId,
      {
        page: offerState.page,
        limit: offerState.limit,
        sort: offerState.sort,
      },
      {
        ...(client !== undefined ? { client } : {}),
        signal: controller.signal,
      },
    )
      .then((page) => {
        if (controller.signal.aborted || requestIdRef.current !== requestId) {
          return;
        }
        setData(page.data);
        setMeta(page.meta);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted || requestIdRef.current !== requestId) {
          return;
        }
        if (isApiError(caught)) {
          setError(caught);
          if (
            caught.status === 429 &&
            caught.retryAfterSeconds !== null &&
            caught.retryAfterSeconds > 0
          ) {
            const current = Date.now();
            setNow(current);
            setCooldownUntil(current + caught.retryAfterSeconds * 1000);
          }
        }
      })
      .finally(() => {
        if (controller.signal.aborted || requestIdRef.current !== requestId) {
          return;
        }
        setLoading(false);
      });

    return () => controller.abort();
    // `offerState` is derived from `queryKey`; `offerStateKey` keeps it stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, companyId, productId, hasSession, offerStateKey, reloadToken]);

  useEffect(() => {
    if (cooldownUntil === null) {
      return;
    }
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= cooldownUntil) {
        setCooldownUntil(null);
      }
    }, 500);
    return () => window.clearInterval(interval);
  }, [cooldownUntil]);

  const cooldownRemaining =
    cooldownUntil !== null && cooldownUntil > now
      ? Math.max(1, Math.ceil((cooldownUntil - now) / 1000))
      : 0;

  const retry = useCallback(() => {
    setReloadToken((value) => value + 1);
  }, []);

  function navigate(next: OfferListState): void {
    const nextPath = buildOfferPath(companyId, productId, next);
    const currentPath = buildOfferPath(companyId, productId, offerState);
    if (nextPath === currentPath) {
      return;
    }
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

  const searchPath = `/store/${encodeURIComponent(companyId)}/search`;
  const workspacePath = `/store/${encodeURIComponent(companyId)}`;
  const status = error?.status ?? null;
  const isAccessDenied = status === 403;
  const isRegionRequired = status === 422;
  const isNotFound = status === 404;
  const localizedError =
    error !== null ? getLocalizedApiErrorMessage(error, locale) : dict.apiErrors.generic;
  const paginationLabels = {
    navigation: dict.pagination.navigation,
    previous: dict.pagination.previous,
    next: dict.pagination.next,
    page: (page: number, totalPages: number) =>
      fillTemplate(dict.pagination.page, { page, totalPages }),
  };
  const product = data?.product ?? null;
  const baseQuantity =
    product !== null
      ? (formatDecimalString(product.baseQuantity, locale, { trimTrailingZeros: true }) ?? '—')
      : '—';

  return (
    <div className="app-shell">
      <AppHeader client={client} showLogout />
      <main className="app-main">
        <div className="app-container">
          <div className="search-page-head">
            <div>
              <h1 className="app-title">
                {product !== null ? product.name : dict.storeSearch.offersTitle}
              </h1>
              {product !== null && product.nameRu !== null && product.nameRu !== product.name && (
                <p className="app-description">{product.nameRu}</p>
              )}
            </div>
            <div className="app-actions">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => router.push(searchPath)}
              >
                {dict.storeSearch.backToSearch}
              </Button>
            </div>
          </div>

          {product !== null && (
            <section className="app-card" aria-label={dict.storeSearch.offersTitle}>
              <div className="product-meta-list">
                {product.brand !== null && <span>{product.brand}</span>}
                {product.category !== null && <span>{product.category}</span>}
                <span>
                  {dimensionLabel(dict, product.dimension)} · {baseQuantity}{' '}
                  {baseUnitLabel(dict, product.baseUnit)}
                </span>
                {product.barcode !== null && (
                  <span>
                    {dict.storeSearch.barcodeLabel}: {product.barcode}
                  </span>
                )}
              </div>
              <div className="app-notice-list">
                <Alert tone="info">
                  {dict.storeSearch.comparisonBasisLabel}:{' '}
                  <ComparisonBasisLabel basis={data?.comparisonBasis ?? ''} />
                </Alert>
              </div>
              <div className="offers-toolbar">
                <Field label={dict.storeSearch.offerSortLabel} className="search-sort">
                  <Select
                    value={offerState.sort}
                    disabled={loading || cooldownRemaining > 0}
                    onChange={(event) => {
                      const sort: OfferSort =
                        event.target.value === 'price_desc' ? 'price_desc' : 'price_asc';
                      navigate({ ...offerState, sort, page: 1 });
                    }}
                  >
                    <option value="price_asc">{dict.storeSearch.sortPriceAsc}</option>
                    <option value="price_desc">{dict.storeSearch.sortPriceDesc}</option>
                  </Select>
                </Field>
              </div>
            </section>
          )}

          {isAccessDenied && (
            <div className="app-notice-list">
              <ErrorState
                title={dict.storeSearch.accessDeniedTitle}
                description={dict.storeSearch.accessDeniedDescription}
                action={
                  <div className="app-actions">
                    <Button
                      variant="secondary"
                      onClick={() => router.push('/select-company')}
                    >
                      {dict.companies.chooseAnother}
                    </Button>
                    <Button variant="ghost" onClick={() => router.push(searchPath)}>
                      {dict.storeSearch.backToSearch}
                    </Button>
                  </div>
                }
              />
            </div>
          )}

          {isRegionRequired && (
            <div className="app-notice-list">
              <ErrorState
                title={dict.storeSearch.regionRequiredTitle}
                description={dict.storeSearch.regionRequiredDescription}
                action={
                  <Button variant="secondary" onClick={() => router.push(workspacePath)}>
                    {dict.storeSearch.backToWorkspace}
                  </Button>
                }
              />
            </div>
          )}

          {isNotFound && (
            <div className="app-notice-list">
              <ErrorState
                title={dict.storeSearch.productNotFoundTitle}
                description={dict.storeSearch.productNotFoundDescription}
                action={
                  <Button variant="secondary" onClick={() => router.push(searchPath)}>
                    {dict.storeSearch.backToSearch}
                  </Button>
                }
              />
            </div>
          )}

          {error !== null && !isAccessDenied && !isRegionRequired && !isNotFound && (
            <div className="app-notice-list">
              <ErrorState
                title={dict.storeSearch.offersErrorTitle}
                description={localizedError}
                action={
                  <Button
                    variant="secondary"
                    onClick={retry}
                    disabled={loading || cooldownRemaining > 0}
                  >
                    {dict.common.retry}
                  </Button>
                }
              />
            </div>
          )}

          {cooldownRemaining > 0 && (
            <p className="app-hint" role="status" style={{ marginTop: 12 }}>
              {fillTemplate(dict.storeSearch.retryAfter, {
                seconds: cooldownRemaining,
              })}
            </p>
          )}

          {loading && error === null && (
            <div className="app-notice-list" aria-busy="true">
              <LoadingIndicator label={dict.storeSearch.loadingOffers} />
              <Skeleton height={150} />
              <Skeleton height={150} />
            </div>
          )}

          {!loading && error === null && data !== null && meta !== null && (
            <section className="search-results-section" aria-live="polite">
              <OfferComparisonList
                offers={data.offers}
                companyId={companyId}
                productId={productId}
                productName={product?.name ?? productId}
                client={client}
                onRefreshOffers={retry}
              />
              {meta.totalPages > 1 && (
                <div style={{ marginTop: 18 }}>
                  <Pagination
                    page={meta.page}
                    totalPages={meta.totalPages}
                    onPageChange={(page) => navigate({ ...offerState, page })}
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
