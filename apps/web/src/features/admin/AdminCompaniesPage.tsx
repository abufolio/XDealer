'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Alert } from '../../components/ui';
import { Badge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input } from '../../components/ui/Input';
import { Pagination } from '../../components/ui/Pagination';
import { SafeCompanyLogo } from '../../components/ui/SafeCompanyLogo';
import { Select } from '../../components/ui/Select';
import { Skeleton } from '../../components/ui/Skeleton';
import { useLocale } from '../../providers/LocaleProvider';
import type { ApiClient } from '../../lib/api/client';
import { getLocalizedApiErrorMessage } from '../../lib/api/error-messages';
import { ApiError, isApiError } from '../../lib/api/errors';
import type { CompanyStatus } from '../../lib/api/contracts';
import { sessionStore } from '../../lib/api/session';
import {
  listAdminCompanies,
  type AdminCompany,
  type AdminCompanySortField,
  type AdminCompanySortOrder,
} from '../../lib/api/admin-companies';
import { formatDateTime } from '../../lib/format/datetime';
import { companyInitials } from '../../lib/format/initials';
import { AdminIcon } from './icons';
import { AdminPageHeader } from './AdminPageHeader';
import { useAdminForbiddenRefresh, useAdminProfileContext } from './AdminProfileContext';

const PAGE_SIZE_OPTIONS = [20, 50, 100] as const;
const SEARCH_DEBOUNCE_MS = 350;
const MAX_PAGE_DEPTH = 10000;
const DEFAULT_RATE_LIMIT_SECONDS = 5;

type CompanyStatusValue =
  | 'all'
  | 'pending'
  | 'verified'
  | 'rejected'
  | 'suspended'
  | 'inactive';

interface CompanyListState {
  readonly items: readonly AdminCompany[];
  readonly page: number;
  readonly limit: number;
  readonly total: number;
  readonly totalPages: number;
}

function statusTone(status: string): 'neutral' | 'success' | 'warning' | 'danger' | 'copper' {
  switch (status) {
    case 'verified':
      return 'success';
    case 'pending':
      return 'warning';
    case 'rejected':
      return 'danger';
    case 'suspended':
      return 'copper';
    default:
      return 'neutral';
  }
}

function statusLabel(status: string, dict: ReturnType<typeof useLocale>['dict']): string {
  switch (status) {
    case 'pending':
      return dict.admin.statusPending;
    case 'verified':
      return dict.admin.statusVerified;
    case 'rejected':
      return dict.admin.statusRejected;
    case 'suspended':
      return dict.admin.statusSuspended;
    case 'inactive':
      return dict.admin.statusInactive;
    default:
      return status;
  }
}

function isRateLimited(error: ApiError): boolean {
  return error.status === 429 || error.code === 'RATE_LIMITED' || error.code === 'TOO_MANY_REQUESTS';
}

export interface AdminCompaniesPageProps {
  readonly client?: ApiClient | undefined;
}

export function AdminCompaniesPage({ client }: AdminCompaniesPageProps) {
  const { locale, dict } = useLocale();
  const profile = useAdminProfileContext();
  const refreshProfileOnForbidden = useAdminForbiddenRefresh();

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<CompanyStatusValue>('all');
  const [sortBy, setSortBy] = useState<AdminCompanySortField>('createdAt');
  const [sortOrder, setSortOrder] = useState<AdminCompanySortOrder>('desc');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<number>(20);

  const [listState, setListState] = useState<CompanyListState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appliedSearchRef = useRef('');
  const requestSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const canRead = profile.canReadDealers;

  // Drop protected data when the capability is removed.
  useEffect(() => {
    if (!canRead) {
      requestSeqRef.current += 1;
      abortRef.current?.abort();
      setListState(null);
      setLoading(false);
      setError(null);
    }
  }, [canRead]);

  // Debounce search input. Any effective change, including clearing to an
  // empty query, resets pagination to page 1. Unchanged trimmed values do not
  // schedule a duplicate request.
  useEffect(() => {
    if (!canRead) {
      return;
    }
    const trimmed = searchInput.trim();
    if (trimmed === appliedSearchRef.current) {
      return;
    }
    const timer = setTimeout(() => {
      debounceTimer.current = null;
      appliedSearchRef.current = trimmed;
      setDebouncedSearch(trimmed);
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    debounceTimer.current = timer;
    return () => {
      clearTimeout(timer);
      if (debounceTimer.current === timer) {
        debounceTimer.current = null;
      }
    };
  }, [searchInput, canRead]);

  // Cancel superseded requests on unmount and invalidate late responses.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestSeqRef.current += 1;
      abortRef.current?.abort();
    };
  }, []);

  // Retry-After countdown for HTTP 429 responses.
  useEffect(() => {
    if (cooldownSeconds <= 0) {
      return;
    }
    const timer = setTimeout(() => {
      setCooldownSeconds((current) => (current > 0 ? current - 1 : 0));
    }, 1000);
    return () => clearTimeout(timer);
  }, [cooldownSeconds]);

  const fetchList = useCallback(async () => {
    if (!canRead) {
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    const generation = sessionStore.getGeneration();
    const isStale = (): boolean =>
      controller.signal.aborted ||
      !mountedRef.current ||
      seq !== requestSeqRef.current ||
      sessionStore.getGeneration() !== generation;

    setLoading(true);
    setError(null);
    setForbidden(false);

    const query: {
      page: number;
      limit: number;
      sortBy: AdminCompanySortField;
      sortOrder: AdminCompanySortOrder;
      q?: string;
      status?: CompanyStatus;
    } = {
      page,
      limit,
      sortBy,
      sortOrder,
    };
    if (debouncedSearch !== '') {
      query.q = debouncedSearch;
    }
    if (statusFilter !== 'all') {
      query.status = statusFilter as CompanyStatus;
    }

    try {
      const response = await listAdminCompanies(query, {
        client,
        signal: controller.signal,
      });
      if (isStale()) {
        return;
      }
      const meta = response.meta;
      // Recover an out-of-range page after result counts shrink.
      const targetPage =
        meta.totalPages <= 0
          ? 1
          : Math.min(Math.max(1, meta.page), meta.totalPages);
      if (targetPage !== page) {
        setPage(targetPage);
        return;
      }
      setListState({
        items: response.data,
        page: meta.page,
        limit: meta.limit,
        total: meta.total,
        totalPages: meta.totalPages,
      });
    } catch (err) {
      if (isStale()) {
        return;
      }
      if (isApiError(err)) {
        if (err.status === 403) {
          setListState(null);
          setForbidden(true);
          // Bounded refresh: the context only refreshes once per session
          // generation, so an unchanged /auth/me cannot cause a 403 loop.
          refreshProfileOnForbidden?.();
          return;
        }
        setError(err);
        if (isRateLimited(err)) {
          setCooldownSeconds(err.retryAfterSeconds ?? DEFAULT_RATE_LIMIT_SECONDS);
        }
      } else {
        setError(
          new ApiError({
            status: 0,
            code: 'NETWORK_ERROR',
            serverMessage: 'Request failed.',
          }),
        );
      }
    } finally {
      if (seq === requestSeqRef.current && !controller.signal.aborted && mountedRef.current) {
        setLoading(false);
      }
    }
  }, [
    canRead,
    page,
    limit,
    debouncedSearch,
    statusFilter,
    sortBy,
    sortOrder,
    client,
    reloadKey,
    refreshProfileOnForbidden,
  ]);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  const cancelPendingSearch = useCallback(() => {
    if (debounceTimer.current !== null) {
      clearTimeout(debounceTimer.current);
      debounceTimer.current = null;
    }
  }, []);

  const handleSearchChange = useCallback((value: string) => {
    setSearchInput(value);
  }, []);

  const handleSearchSubmit = useCallback(() => {
    cancelPendingSearch();
    const trimmed = searchInput.trim();
    appliedSearchRef.current = trimmed;
    setDebouncedSearch(trimmed);
    setPage(1);
  }, [cancelPendingSearch, searchInput]);

  const handleSearchClear = useCallback(() => {
    cancelPendingSearch();
    appliedSearchRef.current = '';
    setSearchInput('');
    setDebouncedSearch('');
    setPage(1);
  }, [cancelPendingSearch]);

  const handleStatusChange = useCallback((value: string) => {
    setStatusFilter(value as CompanyStatusValue);
    setPage(1);
  }, []);

  const handleSortFieldSelect = useCallback(
    (field: AdminCompanySortField) => {
      if (field === sortBy) {
        return;
      }
      setSortBy(field);
      setSortOrder('asc');
      setPage(1);
    },
    [sortBy],
  );

  const handleSortChange = useCallback(
    (field: AdminCompanySortField) => {
      if (sortBy === field) {
        setSortOrder((current) => (current === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortBy(field);
        setSortOrder('asc');
      }
      setPage(1);
    },
    [sortBy],
  );

  const handleSortOrderChange = useCallback((order: AdminCompanySortOrder) => {
    setSortOrder(order);
    setPage(1);
  }, []);

  const handlePageChange = useCallback((nextPage: number) => {
    setPage(nextPage);
  }, []);

  const handleLimitChange = useCallback((value: number) => {
    setLimit(value);
    setPage(1);
  }, []);

  const handleRetry = useCallback(() => {
    if (cooldownSeconds > 0) {
      return;
    }
    setReloadKey((current) => current + 1);
  }, [cooldownSeconds]);

  const handleResetFilters = useCallback(() => {
    cancelPendingSearch();
    appliedSearchRef.current = '';
    setSearchInput('');
    setDebouncedSearch('');
    setStatusFilter('all');
    setSortBy('createdAt');
    setSortOrder('desc');
    setPage(1);
    setLimit(20);
  }, [cancelPendingSearch]);

  const sortIndicator = useCallback(
    (field: AdminCompanySortField): string => {
      if (sortBy !== field) {
        return '↕';
      }
      return sortOrder === 'asc' ? '↑' : '↓';
    },
    [sortBy, sortOrder],
  );

  const ariaSort = useCallback(
    (field: AdminCompanySortField): 'ascending' | 'descending' | 'none' => {
      if (sortBy !== field) {
        return 'none';
      }
      return sortOrder === 'asc' ? 'ascending' : 'descending';
    },
    [sortBy, sortOrder],
  );

  const hasActiveFilters =
    debouncedSearch !== '' ||
    statusFilter !== 'all' ||
    sortBy !== 'createdAt' ||
    sortOrder !== 'desc' ||
    limit !== 20;

  const accessibleTotalPages = useMemo(() => {
    if (listState === null) {
      return 0;
    }
    const depthPages = Math.floor(MAX_PAGE_DEPTH / listState.limit);
    return Math.min(listState.totalPages, depthPages);
  }, [listState]);

  const showingRangeText = useMemo(() => {
    if (listState === null || listState.total === 0) {
      return null;
    }
    const start = (listState.page - 1) * listState.limit + 1;
    const end = Math.min(listState.page * listState.limit, listState.total);
    return dict.admin.resultRange
      .replace('{start}', String(start))
      .replace('{end}', String(end))
      .replace('{total}', String(listState.total));
  }, [listState, dict.admin.resultRange]);

  const depthLimited =
    listState !== null && listState.totalPages > accessibleTotalPages;

  const showEmpty =
    !loading && !forbidden && error === null && listState !== null && listState.items.length === 0;
  const isNoResults = showEmpty && (debouncedSearch !== '' || statusFilter !== 'all');

  const rateLimitedError = error !== null && isRateLimited(error);
  const errorTitle = rateLimitedError
    ? dict.admin.rateLimitedTitle
    : dict.admin.companiesErrorTitle;
  const errorDescription =
    error === null
      ? ''
      : rateLimitedError && cooldownSeconds > 0
        ? dict.admin.rateLimitedDescription.replace('{seconds}', String(cooldownSeconds))
        : getLocalizedApiErrorMessage(error, locale);

  if (!canRead || forbidden) {
    return (
      <div className="admin-page">
        <AdminPageHeader title={dict.admin.companiesTitle} />
        <div className="admin-panel">
          <EmptyState
            title={dict.admin.accessDeniedTitle}
            description={dict.admin.companiesDeniedDescription}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title={dict.admin.companiesTitle}
        description={dict.admin.companiesDescription}
      />

      <section className="admin-panel" aria-labelledby="admin-companies-title">
        <h2 id="admin-companies-title" className="admin-sr-only">
          {dict.admin.tableCaption}
        </h2>

        <div className="admin-companies-toolbar">
          <div className="admin-companies-toolbar-row">
            <div className="admin-search-field">
              <AdminIcon name="search" size={17} />
              <Input
                id="admin-company-search"
                type="search"
                className="admin-control"
                value={searchInput}
                onChange={(event) => handleSearchChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    handleSearchSubmit();
                  }
                }}
                placeholder={dict.admin.searchPlaceholder}
                aria-label={dict.admin.searchLabel}
              />
              {searchInput !== '' && (
                <button
                  type="button"
                  className="admin-search-clear"
                  onClick={handleSearchClear}
                  aria-label={dict.admin.searchClear}
                  title={dict.admin.searchClear}
                >
                  <AdminIcon name="close" size={15} />
                </button>
              )}
            </div>

            <div className="admin-filter-field">
              <label htmlFor="admin-status-filter" className="admin-filter-label">
                {dict.admin.statusFilterLabel}
              </label>
              <Select
                id="admin-status-filter"
                className="admin-control"
                value={statusFilter}
                onChange={(event) => handleStatusChange(event.target.value)}
              >
                <option value="all">{dict.admin.statusAll}</option>
                <option value="pending">{dict.admin.statusPending}</option>
                <option value="verified">{dict.admin.statusVerified}</option>
                <option value="rejected">{dict.admin.statusRejected}</option>
                <option value="suspended">{dict.admin.statusSuspended}</option>
                <option value="inactive">{dict.admin.statusInactive}</option>
              </Select>
            </div>

            <div className="admin-filter-field admin-page-size-field">
              <label htmlFor="admin-page-size" className="admin-filter-label">
                {dict.admin.pageSizeLabel}
              </label>
              <Select
                id="admin-page-size"
                className="admin-control"
                value={limit}
                onChange={(event) => handleLimitChange(Number(event.target.value))}
              >
                {PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </Select>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                className="admin-btn admin-btn-secondary admin-reset-btn"
                onClick={handleResetFilters}
              >
                {dict.admin.resetFilters}
              </button>
            )}
          </div>

          <div className="admin-mobile-sort" role="group" aria-label={dict.admin.sortLabel}>
            <div className="admin-filter-field admin-mobile-sort-field">
              <label htmlFor="admin-mobile-sort-field" className="admin-filter-label">
                {dict.admin.sortLabel}
              </label>
              <Select
                id="admin-mobile-sort-field"
                className="admin-control"
                value={sortBy}
                onChange={(event) =>
                  handleSortFieldSelect(event.target.value as AdminCompanySortField)
                }
              >
                <option value="createdAt">{dict.admin.sortFieldCreated}</option>
                <option value="updatedAt">{dict.admin.sortFieldUpdated}</option>
                <option value="name">{dict.admin.sortFieldName}</option>
              </Select>
            </div>
            <button
              type="button"
              className="admin-btn admin-btn-secondary admin-mobile-sort-dir"
              onClick={() => handleSortOrderChange(sortOrder === 'asc' ? 'desc' : 'asc')}
              aria-label={
                sortOrder === 'asc' ? dict.admin.sortAscending : dict.admin.sortDescending
              }
            >
              <span aria-hidden="true">{sortOrder === 'asc' ? '↑' : '↓'}</span>
              {sortOrder === 'asc' ? dict.admin.sortAscending : dict.admin.sortDescending}
            </button>
          </div>

          {showingRangeText !== null && (
            <p className="admin-result-range" aria-live="polite">
              {showingRangeText}
            </p>
          )}
        </div>

        {error !== null && (
          <div className="admin-table-error">
            <ErrorState
              title={errorTitle}
              description={errorDescription}
              action={
                <button
                  type="button"
                  className="admin-btn admin-btn-primary"
                  onClick={handleRetry}
                  disabled={rateLimitedError && cooldownSeconds > 0}
                >
                  {dict.admin.retry}
                </button>
              }
            />
          </div>
        )}

        {loading && listState === null && <AdminCompaniesSkeleton />}

        {showEmpty && !isNoResults && (
          <EmptyState
            title={dict.admin.emptyDealersTitle}
            description={dict.admin.emptyDealersDescription}
          />
        )}

        {showEmpty && isNoResults && (
          <EmptyState
            title={dict.admin.noResultsTitle}
            description={dict.admin.noResultsDescription}
            action={
              <button
                type="button"
                className="admin-btn admin-btn-secondary"
                onClick={handleResetFilters}
              >
                {dict.admin.resetFilters}
              </button>
            }
          />
        )}

        {listState !== null && listState.items.length > 0 && (
          <>
            <div className="admin-table-wrap">
              <table className="admin-data-table">
                <caption className="admin-sr-only">{dict.admin.tableCaption}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="admin-col-company" aria-sort={ariaSort('name')}>
                      <button
                        type="button"
                        className={
                          sortBy === 'name' ? 'admin-sort-btn is-active' : 'admin-sort-btn'
                        }
                        onClick={() => handleSortChange('name')}
                      >
                        {dict.admin.columnCompany}
                        <span className="admin-sort-indicator" aria-hidden="true">
                          {sortIndicator('name')}
                        </span>
                      </button>
                    </th>
                    <th scope="col" className="admin-col-status">
                      {dict.admin.columnStatus}
                    </th>
                    <th scope="col" className="admin-col-date" aria-sort={ariaSort('createdAt')}>
                      <button
                        type="button"
                        className={
                          sortBy === 'createdAt' ? 'admin-sort-btn is-active' : 'admin-sort-btn'
                        }
                        onClick={() => handleSortChange('createdAt')}
                      >
                        {dict.admin.columnCreated}
                        <span className="admin-sort-indicator" aria-hidden="true">
                          {sortIndicator('createdAt')}
                        </span>
                      </button>
                    </th>
                    <th scope="col" className="admin-col-date" aria-sort={ariaSort('updatedAt')}>
                      <button
                        type="button"
                        className={
                          sortBy === 'updatedAt' ? 'admin-sort-btn is-active' : 'admin-sort-btn'
                        }
                        onClick={() => handleSortChange('updatedAt')}
                      >
                        {dict.admin.columnUpdated}
                        <span className="admin-sort-indicator" aria-hidden="true">
                          {sortIndicator('updatedAt')}
                        </span>
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {listState.items.map((company) => (
                    <tr key={company.id}>
                      <td className="admin-col-company">
                        <div className="admin-company-cell">
                          <SafeCompanyLogo
                            src={company.logoUrl}
                            label={dict.admin.logoAlt.replace('{name}', company.name)}
                            initials={companyInitials(company.name)}
                            size="sm"
                          />
                          <span className="admin-company-name">{company.name}</span>
                        </div>
                      </td>
                      <td className="admin-col-status">
                        <Badge
                          tone={statusTone(company.status)}
                          className="admin-status-badge"
                          data-status={company.status}
                        >
                          {statusLabel(company.status, dict)}
                        </Badge>
                      </td>
                      <td className="admin-col-date">
                        {formatDateTime(company.createdAt, locale)}
                      </td>
                      <td className="admin-col-date">
                        {formatDateTime(company.updatedAt, locale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="admin-mobile-list" aria-label={dict.admin.tableCaption}>
              {listState.items.map((company) => (
                <li key={company.id} className="admin-mobile-item">
                  <SafeCompanyLogo
                    src={company.logoUrl}
                    label={dict.admin.logoAlt.replace('{name}', company.name)}
                    initials={companyInitials(company.name)}
                    size="sm"
                  />
                  <div className="admin-mobile-item-body">
                    <p className="admin-company-name">{company.name}</p>
                    <div className="admin-mobile-item-meta">
                      <Badge
                        tone={statusTone(company.status)}
                        className="admin-status-badge"
                        data-status={company.status}
                      >
                        {statusLabel(company.status, dict)}
                      </Badge>
                      <span className="admin-mobile-item-date">
                        <span className="admin-sr-only">{dict.admin.columnCreated}: </span>
                        {formatDateTime(company.createdAt, locale)}
                      </span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            {depthLimited && (
              <Alert tone="info" title={dict.admin.depthWarningTitle}>
                <p>{dict.admin.depthWarningDescription}</p>
              </Alert>
            )}

            {accessibleTotalPages > 1 && (
              <div className="admin-pagination-row">
                <Pagination
                  page={Math.min(listState.page, accessibleTotalPages)}
                  totalPages={accessibleTotalPages}
                  onPageChange={handlePageChange}
                  labels={{
                    navigation: dict.admin.paginationLabel,
                    previous: dict.admin.previousPage,
                    next: dict.admin.nextPage,
                    page: (current, total) =>
                      dict.admin.pageIndicator
                        .replace('{current}', String(current))
                        .replace('{total}', String(total)),
                  }}
                  disabled={loading}
                />
              </div>
            )}
          </>
        )}

        {loading && listState !== null && (
          <div className="admin-table-loading-overlay" aria-live="polite">
            <Skeleton height={20} />
          </div>
        )}
      </section>
    </div>
  );
}

function AdminCompaniesSkeleton() {
  return (
    <div className="admin-table-skeleton" aria-busy="true" aria-live="polite">
      <span className="admin-sr-only">…</span>
      <div className="admin-skeleton-row">
        <Skeleton height={18} width="40%" />
      </div>
      {Array.from({ length: 6 }).map((_, index) => (
        <div className="admin-skeleton-row" key={index}>
          <Skeleton height={44} />
        </div>
      ))}
    </div>
  );
}
