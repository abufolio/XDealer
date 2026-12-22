'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { AppHeader } from '../../components/app/AppHeader';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingIndicator,
  Pagination,
  Skeleton,
} from '../../components/ui';
import type { ApiClient } from '../../lib/api/client';
import type { PaginationMeta } from '../../lib/api/contracts';
import { getLocalizedApiErrorMessage } from '../../lib/api/error-messages';
import { isApiError, type ApiError } from '../../lib/api/errors';
import {
  searchProducts,
  type StoreSearchProductView,
} from '../../lib/api/store-search';
import { fillTemplate } from '../../messages';
import { useLocale } from '../../providers/LocaleProvider';
import { useSession } from '../../providers/SessionProvider';
import { useRequireSession } from '../auth/useRequireSession';
import { ProductResults } from './ProductResults';
import { ProductSearchForm, type ProductSearchDraft } from './ProductSearchForm';
import {
  buildSearchPath,
  defaultSearchState,
  hasActiveSearchFilters,
  parseSearchState,
  type SearchSort,
  type StoreSearchState,
} from './search-params';

export interface StoreSearchScreenProps {
  readonly companyId: string;
  readonly client?: ApiClient | undefined;
}

export function StoreSearchScreen({ companyId, client }: StoreSearchScreenProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchKey = searchParams.toString();
  const state = useMemo(
    () => parseSearchState(new URLSearchParams(searchKey)),
    [searchKey],
  );
  const { locale, dict } = useLocale();
  const { session } = useSession();
  const authenticated = useRequireSession(buildSearchPath(companyId, state));

  const [products, setProducts] = useState<readonly StoreSearchProductView[] | null>(null);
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
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setProducts(null);
    setMeta(null);

    const options = {
      ...(client !== undefined ? { client } : {}),
      signal: controller.signal,
    };
    searchProducts(
      companyId,
      {
        page: state.page,
        limit: state.limit,
        sort: state.sort,
        ...(state.q !== '' ? { q: state.q } : {}),
        ...(state.brand !== '' ? { brand: state.brand } : {}),
        ...(state.category !== '' ? { category: state.category } : {}),
        ...(state.barcode !== '' ? { barcode: state.barcode } : {}),
      },
      options,
    )
      .then((page) => {
        if (controller.signal.aborted || requestIdRef.current !== requestId) {
          return;
        }
        setProducts(page.data);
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
        } else {
          setError(null);
          setProducts(null);
          setMeta(null);
        }
      })
      .finally(() => {
        if (controller.signal.aborted || requestIdRef.current !== requestId) {
          return;
        }
        setLoading(false);
      });

    return () => controller.abort();
    // `state` is derived from `searchKey`; `stateKey` keeps the dependency stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, companyId, hasSession, stateKey, reloadToken]);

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

  function navigate(next: StoreSearchState): void {
    const nextPath = buildSearchPath(companyId, next);
    const currentPath = buildSearchPath(companyId, state);
    if (nextPath === currentPath) {
      return;
    }
    router.push(nextPath);
  }

  function handleSubmit(draft: ProductSearchDraft): void {
    navigate({
      ...state,
      q: draft.q,
      brand: draft.brand,
      category: draft.category,
      barcode: draft.barcode,
      page: 1,
    });
  }

  function handleClear(): void {
    const empty = defaultSearchState();
    navigate({
      ...empty,
      limit: state.limit,
    });
  }

  function handleSortChange(sort: SearchSort): void {
    navigate({ ...state, sort, page: 1 });
  }

  function handlePageChange(page: number): void {
    navigate({ ...state, page });
  }

  function openProduct(productId: string): void {
    router.push(
      `/store/${encodeURIComponent(companyId)}/products/${encodeURIComponent(productId)}`,
    );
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
  const isRegionRequired = status === 422;
  const showForm = !isAccessDenied && !isRegionRequired;
  const workspacePath = `/store/${encodeURIComponent(companyId)}`;
  const paginationLabels = {
    navigation: dict.pagination.navigation,
    previous: dict.pagination.previous,
    next: dict.pagination.next,
    page: (page: number, totalPages: number) =>
      fillTemplate(dict.pagination.page, { page, totalPages }),
  };
  const localizedError =
    error !== null ? getLocalizedApiErrorMessage(error, locale) : dict.apiErrors.generic;

  return (
    <div className="app-shell">
      <AppHeader client={client} showLogout />
      <main className="app-main">
        <div className="app-container">
          <div className="search-page-head">
            <div>
              <h1 className="app-title">{dict.storeSearch.title}</h1>
              <p className="app-description">{dict.storeSearch.description}</p>
            </div>
            <div className="app-actions">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => router.push(workspacePath)}
              >
                {dict.storeSearch.backToWorkspace}
              </Button>
            </div>
          </div>

          {showForm && (
            <section className="app-card" aria-label={dict.storeSearch.title}>
              <ProductSearchForm
                state={state}
                loading={loading}
                disabled={cooldownRemaining > 0}
                onSubmit={handleSubmit}
                onClear={handleClear}
                onSortChange={handleSortChange}
              />
              {cooldownRemaining > 0 && (
                <p className="app-hint" role="status" style={{ marginTop: 12 }}>
                  {fillTemplate(dict.storeSearch.retryAfter, {
                    seconds: cooldownRemaining,
                  })}
                </p>
              )}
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
                    <Button variant="ghost" onClick={() => router.push(workspacePath)}>
                      {dict.storeSearch.backToWorkspace}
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
                  <Button
                    variant="secondary"
                    onClick={() => router.push(workspacePath)}
                  >
                    {dict.storeSearch.backToWorkspace}
                  </Button>
                }
              />
            </div>
          )}

          {error !== null && !isAccessDenied && !isRegionRequired && (
            <div className="app-notice-list">
              <ErrorState
                title={dict.storeSearch.errorTitle}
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

          {loading && error === null && (
            <div className="app-notice-list" aria-busy="true">
              <LoadingIndicator label={dict.storeSearch.loadingSearch} />
              <div className="product-results" aria-hidden="true">
                <Skeleton height={180} />
                <Skeleton height={180} />
              </div>
            </div>
          )}

          {!loading && error === null && meta !== null && products !== null && (
            <section className="search-results-section" aria-live="polite">
              <div className="search-toolbar">
                <p className="app-hint" role="status">
                  {fillTemplate(dict.storeSearch.resultCount, { count: meta.total })}
                </p>
              </div>

              {products.length === 0 ? (
                <div className="app-notice-list">
                  <EmptyState
                    title={dict.storeSearch.emptyTitle}
                    description={dict.storeSearch.emptyDescription}
                    action={
                      hasActiveSearchFilters(state) ? (
                        <Button variant="secondary" onClick={handleClear}>
                          {dict.storeSearch.clearFilters}
                        </Button>
                      ) : undefined
                    }
                  />
                </div>
              ) : (
                <ProductResults
                  products={products}
                  companyId={companyId}
                  onOpen={openProduct}
                />
              )}

              {meta.totalPages > 1 && (
                <div style={{ marginTop: 18 }}>
                  <Pagination
                    page={meta.page}
                    totalPages={meta.totalPages}
                    onPageChange={handlePageChange}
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
