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
import { ApiError, isApiError } from '../../lib/api/errors';
import {
  listAdminCompanies,
  type AdminCompany,
  type AdminCompanySortField,
  type AdminCompanySortOrder,
  type ListAdminCompaniesQuery,
} from '../../lib/api/admin-companies';
import { formatDateTime } from '../../lib/format/datetime';
import { AdminIcon } from './icons';
import { AdminPageHeader } from './AdminPageHeader';
import { useAdminProfileContext, useAdminRefresh } from './AdminProfileContext';

const PAGE_SIZE_OPTIONS = [20, 50, 100] as const;
const SEARCH_DEBOUNCE_MS = 350;
const MAX_PAGE_DEPTH = 10000;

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

export interface AdminCompaniesPageProps {
  readonly client?: ApiClient | undefined;
}

export function AdminCompaniesPage({ client }: AdminCompaniesPageProps) {
  const { locale, dict } = useLocale();
  const profile = useAdminProfileContext();
  const refreshProfile = useAdminRefresh();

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
  const [reloadKey, setReloadKey] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canRead = profile.canReadDealers;

  // Drop protected data when the capability is removed.
  useEffect(() => {
    if (!canRead) {
      abortRef.current?.abort();
      setListState(null);
      setLoading(false);
    }
  }, [canRead]);

  // Debounce search input and reset to the first page.
  useEffect(() => {
    if (!canRead) {
      return;
    }
    if (debounceTimer.current !== null) {
      clearTimeout(debounceTimer.current);
    }
    debounceTimer.current = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      if (searchInput.trim() !== '') {
        setPage(1);
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      if (debounceTimer.current !== null) {
        clearTimeout(debounceTimer.current);
      }
    };
  }, [searchInput, canRead]);

  // Cancel superseded requests on unmount.
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const fetchList = useCallback(async () => {
    if (!canRead) {
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    setForbidden(false);

    const query: ListAdminCompaniesQuery = {
      page,
      limit,
      sortBy,
      sortOrder,
    };
    if (debouncedSearch !== '') {
      (query as { q?: string }).q = debouncedSearch;
    }
    if (statusFilter !== 'all') {
      (query as { status?: ListAdminCompaniesQuery['status'] }).status =
        statusFilter as ListAdminCompaniesQuery['status'];
    }

    try {
      const response = await listAdminCompanies(query, {
        client,
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        return;
      }
      setListState({
        items: response.data,
        page: response.meta.page,
        limit: response.meta.limit,
        total: response.meta.total,
        totalPages: response.meta.totalPages,
      });
    } catch (err) {
      if (controller.signal.aborted) {
        return;
      }
      if (isApiError(err)) {
        if (err.status === 403) {
          setListState(null);
          setForbidden(true);
          refreshProfile?.();
          return;
        }
        setError(err);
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
      if (!controller.signal.aborted) {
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
    refreshProfile,
  ]);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  const handleSearchChange = useCallback((value: string) => {
    setSearchInput(value);
  }, []);

  const handleSearchSubmit = useCallback(() => {
    if (debounceTimer.current !== null) {
      clearTimeout(debounceTimer.current);
    }
    setDebouncedSearch(searchInput.trim());
    setPage(1);
  }, [searchInput]);

  const handleSearchClear = useCallback(() => {
    if (debounceTimer.current !== null) {
      clearTimeout(debounceTimer.current);
    }
    setSearchInput('');
    setDebouncedSearch('');
    setPage(1);
  }, []);

  const handleStatusChange = useCallback((value: string) => {
    setStatusFilter(value as CompanyStatusValue);
    setPage(1);
  }, []);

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

  const handlePageChange = useCallback((nextPage: number) => {
    setPage(nextPage);
  }, []);

  const handleLimitChange = useCallback((value: number) => {
    setLimit(value);
    setPage(1);
  }, []);

  const handleRetry = useCallback(() => {
    setReloadKey((current) => current + 1);
  }, []);

  const handleResetFilters = useCallback(() => {
    if (debounceTimer.current !== null) {
      clearTimeout(debounceTimer.current);
    }
    setSearchInput('');
    setDebouncedSearch('');
    setStatusFilter('all');
    setSortBy('createdAt');
    setSortOrder('desc');
    setPage(1);
    setLimit(20);
  }, []);

  const sortIndicator = useCallback(
    (field: AdminCompanySortField): string => {
      if (sortBy !== field) {
        return '';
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

  const showEmpty = !loading && !forbidden && error === null && listState !== null && listState.items.length === 0;
  const isNoResults = showEmpty && (debouncedSearch !== '' || statusFilter !== 'all');

  if (!canRead) {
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

          {showingRangeText !== null && (
            <p className="admin-result-range" aria-live="polite">
              {showingRangeText}
            </p>
          )}
        </div>

        {forbidden && (
          <Alert tone="danger" title={dict.admin.accessDeniedTitle}>
            <p>{dict.admin.companiesDeniedDescription}</p>
          </Alert>
        )}

        {error !== null && (
          <div className="admin-table-error">
            <ErrorState
              title={dict.admin.companiesErrorTitle}
              description={dict.admin.companiesErrorDescription}
              action={
                <button
                  type="button"
                  className="admin-btn admin-btn-primary"
                  onClick={handleRetry}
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
                        className="admin-sort-btn"
                        onClick={() => handleSortChange('name')}
                      >
                        {dict.admin.columnCompany}
                        <span aria-hidden="true">{sortIndicator('name')}</span>
                      </button>
                    </th>
                    <th scope="col" className="admin-col-status">
                      {dict.admin.columnStatus}
                    </th>
                    <th scope="col" className="admin-col-date" aria-sort={ariaSort('createdAt')}>
                      <button
                        type="button"
                        className="admin-sort-btn"
                        onClick={() => handleSortChange('createdAt')}
                      >
                        {dict.admin.columnCreated}
                        <span aria-hidden="true">{sortIndicator('createdAt')}</span>
                      </button>
                    </th>
                    <th scope="col" className="admin-col-date" aria-sort={ariaSort('updatedAt')}>
                      <button
                        type="button"
                        className="admin-sort-btn"
                        onClick={() => handleSortChange('updatedAt')}
                      >
                        {dict.admin.columnUpdated}
                        <span aria-hidden="true">{sortIndicator('updatedAt')}</span>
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
                            size="sm"
                          />
                          <span className="admin-company-name">{company.name}</span>
                        </div>
                      </td>
                      <td className="admin-col-status">
                        <Badge tone={statusTone(company.status)}>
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
                    size="sm"
                  />
                  <div className="admin-mobile-item-body">
                    <p className="admin-company-name">{company.name}</p>
                    <div className="admin-mobile-item-meta">
                      <Badge tone={statusTone(company.status)}>
                        {statusLabel(company.status, dict)}
                      </Badge>
                      <span className="admin-mobile-item-date">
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
