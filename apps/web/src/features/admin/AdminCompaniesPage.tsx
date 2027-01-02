'use client';

import Link from 'next/link';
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
import {
  companyStatusLabel,
  companyStatusTone,
  isRateLimitedError,
} from './adminCompanyUi';
import {
  readAdminCompanyListMemory,
  writeAdminCompanyListMemory,
  type AdminCompanyListMemory,
  type CompanyStatusFilter,
} from './adminCompanyListState';
import { useRateLimitCooldown } from './useRateLimitCooldown';

const PAGE_SIZE_OPTIONS = [20, 50, 100] as const;
const SEARCH_DEBOUNCE_MS = 350;
const MAX_PAGE_DEPTH = 10000;
const DEFAULT_RATE_LIMIT_SECONDS = 5;

interface CompanyListState {
  readonly items: readonly AdminCompany[];
  readonly page: number;
  readonly limit: number;
  readonly total: number;
  readonly totalPages: number;
}

export interface AdminCompaniesPageProps {
  readonly client?: ApiClient | undefined;
}

export function AdminCompaniesPage({ client }: AdminCompaniesPageProps) {
  const { locale, dict } = useLocale();
  const profile = useAdminProfileContext();
  const refreshProfileOnForbidden = useAdminForbiddenRefresh();

  const initialMemoryRef = useRef<AdminCompanyListMemory | null | undefined>(undefined);
  if (initialMemoryRef.current === undefined) {
    initialMemoryRef.current = readAdminCompanyListMemory();
  }
  const initialMemory = initialMemoryRef.current;
  const initialSearch = initialMemory?.searchInput ?? '';

  const [searchInput, setSearchInput] = useState(initialSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(initialSearch.trim());
  const [statusFilter, setStatusFilter] = useState<CompanyStatusFilter>(
    initialMemory?.statusFilter ?? 'all',
  );
  const [sortBy, setSortBy] = useState<AdminCompanySortField>(
    initialMemory?.sortBy ?? 'createdAt',
  );
  const [sortOrder, setSortOrder] = useState<AdminCompanySortOrder>(
    initialMemory?.sortOrder ?? 'desc',
  );
  const [page, setPage] = useState(initialMemory?.page ?? 1);
  const [limit, setLimit] = useState<number>(initialMemory?.limit ?? 20);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [listState, setListState] = useState<CompanyListState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appliedSearchRef = useRef(initialSearch.trim());
  const requestSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const scrollRestoredRef = useRef(false);
  const initialScrollYRef = useRef(initialMemory?.scrollY ?? 0);
  const canRead = profile.canReadDealers;

  const {
    remainingSeconds: cooldownRemaining,
    isActive: cooldownActive,
    isBlocked: isCooldownBlocked,
    start: startRateLimitCooldown,
  } = useRateLimitCooldown();

  // Drop protected data when the capability is removed.
  useEffect(() => {
    if (!canRead) {
      requestSeqRef.current += 1;
      abortRef.current?.abort();
      setListState(null);
      setLoading(false);
      setError(null);
      setFiltersOpen(false);
    }
  }, [canRead]);

  // Keep the list query memory (bound to the session generation) in sync.
  useEffect(() => {
    if (!canRead) {
      return;
    }
    writeAdminCompanyListMemory({
      searchInput,
      statusFilter,
      sortBy,
      sortOrder,
      page,
      limit,
    });
  }, [canRead, searchInput, statusFilter, sortBy, sortOrder, page, limit]);

  // Restore the saved scroll position once the list is rendered again.
  useEffect(() => {
    if (scrollRestoredRef.current || loading || listState === null) {
      return;
    }
    scrollRestoredRef.current = true;
    const savedY = initialScrollYRef.current;
    if (savedY > 0 && typeof window !== 'undefined') {
      window.scrollTo(0, savedY);
    }
  }, [loading, listState]);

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

  const fetchList = useCallback(async () => {
    if (!canRead || isCooldownBlocked()) {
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
        if (isRateLimitedError(err)) {
          startRateLimitCooldown(err.retryAfterSeconds ?? DEFAULT_RATE_LIMIT_SECONDS);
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
    isCooldownBlocked,
    startRateLimitCooldown,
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

  const handleSearchChange = useCallback(
    (value: string) => {
      if (cooldownActive) {
        return;
      }
      setSearchInput(value);
    },
    [cooldownActive],
  );

  const handleSearchSubmit = useCallback(() => {
    if (cooldownActive) {
      return;
    }
    cancelPendingSearch();
    const trimmed = searchInput.trim();
    appliedSearchRef.current = trimmed;
    setDebouncedSearch(trimmed);
    setPage(1);
  }, [cancelPendingSearch, searchInput, cooldownActive]);

  const handleSearchClear = useCallback(() => {
    if (cooldownActive) {
      return;
    }
    cancelPendingSearch();
    appliedSearchRef.current = '';
    setSearchInput('');
    setDebouncedSearch('');
    setPage(1);
  }, [cancelPendingSearch, cooldownActive]);

  const handleStatusChange = useCallback(
    (value: string) => {
      if (cooldownActive) {
        return;
      }
      setStatusFilter(value as CompanyStatusFilter);
      setPage(1);
    },
    [cooldownActive],
  );

  const handleSortFieldSelect = useCallback(
    (field: AdminCompanySortField) => {
      if (cooldownActive || field === sortBy) {
        return;
      }
      setSortBy(field);
      setSortOrder('asc');
      setPage(1);
    },
    [sortBy, cooldownActive],
  );

  const handleSortChange = useCallback(
    (field: AdminCompanySortField) => {
      if (cooldownActive) {
        return;
      }
      if (sortBy === field) {
        setSortOrder((current) => (current === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortBy(field);
        setSortOrder('asc');
      }
      setPage(1);
    },
    [sortBy, cooldownActive],
  );

  const handleSortOrderChange = useCallback(
    (order: AdminCompanySortOrder) => {
      if (cooldownActive) {
        return;
      }
      setSortOrder(order);
      setPage(1);
    },
    [cooldownActive],
  );

  const handlePageChange = useCallback(
    (nextPage: number) => {
      if (cooldownActive) {
        return;
      }
      setPage(nextPage);
    },
    [cooldownActive],
  );

  const handleLimitChange = useCallback(
    (value: number) => {
      if (cooldownActive) {
        return;
      }
      setLimit(value);
      setPage(1);
    },
    [cooldownActive],
  );

  const handleRetry = useCallback(() => {
    if (isCooldownBlocked()) {
      return;
    }
    setReloadKey((current) => current + 1);
  }, [isCooldownBlocked]);

  const handleResetFilters = useCallback(() => {
    if (cooldownActive) {
      return;
    }
    cancelPendingSearch();
    appliedSearchRef.current = '';
    setSearchInput('');
    setDebouncedSearch('');
    setStatusFilter('all');
    setSortBy('createdAt');
    setSortOrder('desc');
    setPage(1);
    setLimit(20);
  }, [cancelPendingSearch, cooldownActive]);

  const saveListScroll = useCallback(() => {
    if (typeof window !== 'undefined') {
      writeAdminCompanyListMemory({ scrollY: window.scrollY });
    }
  }, []);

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

  const activeFilterCount = [
    debouncedSearch !== '',
    statusFilter !== 'all',
    sortBy !== 'createdAt',
    sortOrder !== 'desc',
    limit !== 20,
  ].filter(Boolean).length;
  const hasActiveFilters = activeFilterCount > 0;

  const filtersToggleLabel =
    activeFilterCount > 0
      ? `${dict.admin.filtersToggle} (${dict.admin.activeFiltersLabel.replace('{count}', String(activeFilterCount))})`
      : dict.admin.filtersToggle;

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
  const isNoResults = showEmpty && hasActiveFilters;

  const rateLimitedError = error !== null && isRateLimitedError(error);
  const errorTitle = rateLimitedError
    ? dict.admin.rateLimitedTitle
    : dict.admin.companiesErrorTitle;
  const errorDescription =
    error === null
      ? ''
      : rateLimitedError && cooldownRemaining > 0
        ? dict.admin.rateLimitedDescription.replace('{seconds}', String(cooldownRemaining))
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
                disabled={cooldownActive}
              />
              {searchInput !== '' && (
                <button
                  type="button"
                  className="admin-search-clear"
                  onClick={handleSearchClear}
                  aria-label={dict.admin.searchClear}
                  title={dict.admin.searchClear}
                  disabled={cooldownActive}
                >
                  <AdminIcon name="close" size={15} />
                </button>
              )}
            </div>

            <button
              type="button"
              className="admin-filters-toggle"
              aria-expanded={filtersOpen}
              aria-controls="admin-filters-panel"
              aria-label={filtersToggleLabel}
              onClick={() => setFiltersOpen((current) => !current)}
            >
              <AdminIcon name="chevronDown" size={16} />
              <span>{dict.admin.filtersToggleShort}</span>
              {activeFilterCount > 0 && (
                <span className="admin-filter-count" aria-hidden="true">
                  {activeFilterCount}
                </span>
              )}
            </button>

            <div
              id="admin-filters-panel"
              role="group"
              aria-label={dict.admin.filtersPanelLabel}
              className={filtersOpen ? 'admin-filter-controls is-open' : 'admin-filter-controls'}
            >
              <div className="admin-filter-field">
                <label htmlFor="admin-status-filter" className="admin-filter-label">
                  {dict.admin.statusFilterLabel}
                </label>
                <Select
                  id="admin-status-filter"
                  className="admin-control"
                  value={statusFilter}
                  onChange={(event) => handleStatusChange(event.target.value)}
                  disabled={cooldownActive}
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
                  disabled={cooldownActive}
                >
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </Select>
              </div>

              <div
                className="admin-mobile-sort"
                role="group"
                aria-label={dict.admin.sortLabel}
              >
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
                    disabled={cooldownActive}
                  >
                    <option value="createdAt">{dict.admin.sortFieldCreated}</option>
                    <option value="updatedAt">{dict.admin.sortFieldUpdated}</option>
                    <option value="name">{dict.admin.sortFieldName}</option>
                  </Select>
                </div>
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary admin-mobile-sort-dir"
                  onClick={() =>
                    handleSortOrderChange(sortOrder === 'asc' ? 'desc' : 'asc')
                  }
                  aria-label={
                    sortOrder === 'asc' ? dict.admin.sortAscending : dict.admin.sortDescending
                  }
                  disabled={cooldownActive}
                >
                  <span aria-hidden="true">{sortOrder === 'asc' ? '↑' : '↓'}</span>
                  {sortOrder === 'asc' ? dict.admin.sortAscending : dict.admin.sortDescending}
                </button>
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary admin-reset-btn"
                  onClick={handleResetFilters}
                  disabled={cooldownActive}
                >
                  {dict.admin.resetFilters}
                </button>
              )}
            </div>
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
                  disabled={rateLimitedError && cooldownActive}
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
                disabled={cooldownActive}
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
                        disabled={cooldownActive}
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
                        disabled={cooldownActive}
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
                        disabled={cooldownActive}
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
                          <Link
                            href={`/admin/companies/${company.id}`}
                            className="admin-company-name admin-company-link"
                            onClick={saveListScroll}
                          >
                            {company.name}
                          </Link>
                        </div>
                      </td>
                      <td className="admin-col-status">
                        <Badge
                          tone={companyStatusTone(company.status)}
                          className="admin-status-badge"
                          data-status={company.status}
                        >
                          {companyStatusLabel(company.status, dict.admin)}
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
                    <Link
                      href={`/admin/companies/${company.id}`}
                      className="admin-company-name admin-company-link admin-company-link-mobile"
                      onClick={saveListScroll}
                    >
                      {company.name}
                    </Link>
                    <div className="admin-mobile-item-meta">
                      <Badge
                        tone={companyStatusTone(company.status)}
                        className="admin-status-badge"
                        data-status={company.status}
                      >
                        {companyStatusLabel(company.status, dict.admin)}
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
                  disabled={loading || cooldownActive}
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
