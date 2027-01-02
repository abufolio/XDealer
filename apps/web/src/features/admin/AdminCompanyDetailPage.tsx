'use client';

import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import {
  Alert,
  Badge,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  SafeCompanyLogo,
  Skeleton,
} from '../../components/ui';
import { useLocale } from '../../providers/LocaleProvider';
import type { ApiClient } from '../../lib/api/client';
import { getLocalizedApiErrorMessage } from '../../lib/api/error-messages';
import { ApiError, isApiError } from '../../lib/api/errors';
import { sessionStore } from '../../lib/api/session';
import {
  getAdminCompany,
  moderateAdminCompany,
  type AdminCompanyDetail,
  type AdminModerationAction,
} from '../../lib/api/admin-companies';
import { formatDateTime } from '../../lib/format/datetime';
import { companyInitials } from '../../lib/format/initials';
import type { Dictionary } from '../../messages';
import { AdminBreadcrumbs } from './AdminBreadcrumbs';
import { AdminIcon, type AdminIconName } from './icons';
import { AdminPageHeader } from './AdminPageHeader';
import { useAdminForbiddenRefresh, useAdminProfileContext } from './AdminProfileContext';
import {
  MODERATION_ACTIONS_BY_STATUS,
  companyStatusLabel,
  companyStatusTone,
  isRateLimitedError,
  isValidCompanyId,
} from './adminCompanyUi';
import { useRateLimitCooldown } from './useRateLimitCooldown';

const REASON_MAX_LENGTH = 255;
const DEFAULT_RATE_LIMIT_SECONDS = 5;

type AdminDictionary = Dictionary['admin'];

interface ActionMeta {
  readonly label: string;
  readonly confirmLabel: string;
  readonly consequence: string;
  readonly success: string;
  readonly destructive: boolean;
  readonly requiresReason: boolean;
  readonly icon: AdminIconName;
}

function getActionMeta(action: AdminModerationAction, dict: AdminDictionary): ActionMeta {
  switch (action) {
    case 'approve':
      return {
        label: dict.actionApprove,
        confirmLabel: dict.confirmApprove,
        consequence: dict.consequenceApprove,
        success: dict.successApproved,
        destructive: false,
        requiresReason: false,
        icon: 'check',
      };
    case 'reject':
      return {
        label: dict.actionReject,
        confirmLabel: dict.confirmReject,
        consequence: dict.consequenceReject,
        success: dict.successRejected,
        destructive: true,
        requiresReason: true,
        icon: 'close',
      };
    case 'suspend':
      return {
        label: dict.actionSuspend,
        confirmLabel: dict.confirmSuspend,
        consequence: dict.consequenceSuspend,
        success: dict.successSuspended,
        destructive: true,
        requiresReason: true,
        icon: 'lock',
      };
    case 'restore':
      return {
        label: dict.actionRestore,
        confirmLabel: dict.confirmRestore,
        consequence: dict.consequenceRestore,
        success: dict.successRestored,
        destructive: false,
        requiresReason: false,
        icon: 'refresh',
      };
    case 'reconsider':
      return {
        label: dict.actionReconsider,
        confirmLabel: dict.confirmReconsider,
        consequence: dict.consequenceReconsider,
        success: dict.successReconsidered,
        destructive: false,
        requiresReason: false,
        icon: 'refresh',
      };
  }
}

function reasonErrorFromApi(error: ApiError, dict: AdminDictionary): string | null {
  for (const detail of error.details) {
    if (detail.field === 'reason' || detail.field.startsWith('reason')) {
      const issue = detail.issue.toLowerCase();
      if (
        issue.includes('255') ||
        issue.includes('at most') ||
        issue.includes('maximum') ||
        issue.includes('shorter') ||
        issue.includes('too long')
      ) {
        return dict.reasonTooLong;
      }
      if (
        issue.includes('longer than or equal to 1') ||
        issue.includes('at least 1') ||
        issue.includes('too short') ||
        issue.includes('empty')
      ) {
        return dict.reasonRequired;
      }
      return dict.reasonInvalid;
    }
  }
  return null;
}

interface ActionDialogState {
  readonly action: AdminModerationAction;
  readonly targetId: string;
  readonly targetName: string;
  readonly reason: string;
  readonly reasonError: string | null;
  readonly submitting: boolean;
  readonly error: ApiError | null;
}

export interface AdminCompanyDetailPageProps {
  readonly companyId: string;
  readonly client?: ApiClient | undefined;
}

function DetailField({
  label,
  children,
}: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <div className="admin-detail-field">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function AdminCompanyDetailPage({ companyId, client }: AdminCompanyDetailPageProps) {
  const { locale, dict } = useLocale();
  const profile = useAdminProfileContext();
  const refreshProfileOnForbidden = useAdminForbiddenRefresh();

  const canRead = profile.canReadDealers;
  const canModerate = profile.canModerateDealers;
  const companyIdValid = isValidCompanyId(companyId);

  const [company, setCompany] = useState<AdminCompanyDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(canRead && companyIdValid);
  const [notFound, setNotFound] = useState(false);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [refreshError, setRefreshError] = useState<ApiError | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [conflictNotice, setConflictNotice] = useState(false);
  const [unknownOutcome, setUnknownOutcome] = useState(false);
  const [dialog, setDialog] = useState<ActionDialogState | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // A confirmed mutation (success or conflict) whose canonical refetch failed
  // leaves the displayed company status unverified. Block every further
  // moderation entry point until a canonical refresh succeeds.
  const stateUncertain =
    refreshError !== null && (successMessage !== null || conflictNotice);
  const actionsBlocked = unknownOutcome || stateUncertain;

  const fetchSeqRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const mutationSeqRef = useRef(0);
  const mutationAbortRef = useRef<AbortController | null>(null);
  const submittingRef = useRef(false);
  const mountedRef = useRef(true);
  const companyIdRef = useRef(companyId);
  const companyRef = useRef<AdminCompanyDetail | null>(null);
  const moderationHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const reasonInputRef = useRef<HTMLTextAreaElement | null>(null);
  const confirmButtonRef = useRef<HTMLButtonElement | null>(null);

  const {
    remainingSeconds: fetchCooldownRemaining,
    isActive: fetchCooldownActive,
    isBlocked: isFetchBlocked,
    start: startFetchCooldown,
  } = useRateLimitCooldown();
  const {
    remainingSeconds: mutationCooldownRemaining,
    isActive: mutationCooldownActive,
    isBlocked: isMutationBlocked,
    start: startMutationCooldown,
  } = useRateLimitCooldown();

  // Unmount cleanup: invalidate in-flight responses and cancel waiters.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      fetchSeqRef.current += 1;
      fetchAbortRef.current?.abort();
      mutationSeqRef.current += 1;
      mutationAbortRef.current?.abort();
      submittingRef.current = false;
    };
  }, []);

  // Route parameter change: clear Dealer A state before Dealer B loads.
  useEffect(() => {
    companyIdRef.current = companyId;
    fetchSeqRef.current += 1;
    fetchAbortRef.current?.abort();
    mutationSeqRef.current += 1;
    mutationAbortRef.current?.abort();
    submittingRef.current = false;
    companyRef.current = null;
    setCompany(null);
    setDialog(null);
    setNotFound(false);
    setDenied(false);
    setError(null);
    setRefreshError(null);
    setSuccessMessage(null);
    setConflictNotice(false);
    setUnknownOutcome(false);
    setLoading(canRead && isValidCompanyId(companyId));
  }, [companyId, canRead]);

  // Permission revocation: drop protected state and close action dialogs.
  useEffect(() => {
    if (!canRead) {
      fetchSeqRef.current += 1;
      fetchAbortRef.current?.abort();
      companyRef.current = null;
      setCompany(null);
      setLoading(false);
      setError(null);
      setRefreshError(null);
      setNotFound(false);
      setDialog(null);
      setSuccessMessage(null);
      setConflictNotice(false);
      setUnknownOutcome(false);
    }
  }, [canRead]);

  useEffect(() => {
    if (!canModerate) {
      mutationSeqRef.current += 1;
      mutationAbortRef.current?.abort();
      submittingRef.current = false;
      setDialog(null);
    }
  }, [canModerate]);

  // Move keyboard focus to the moderation heading after a successful action,
  // because the triggering button may no longer exist after the status update.
  useEffect(() => {
    if (successMessage !== null) {
      moderationHeadingRef.current?.focus();
    }
  }, [successMessage]);

  // A dialog captured for one dealer must not outlive that dealer's view.
  useEffect(() => {
    if (dialog !== null && (company === null || company.id !== dialog.targetId)) {
      setDialog(null);
    }
  }, [dialog, company]);

  const loadDetail = useCallback(async () => {
    if (!canRead || !companyIdValid || isFetchBlocked()) {
      return;
    }
    const requestedId = companyId;
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;
    const seq = fetchSeqRef.current + 1;
    fetchSeqRef.current = seq;
    const generation = sessionStore.getGeneration();
    const isStale = (): boolean =>
      controller.signal.aborted ||
      !mountedRef.current ||
      seq !== fetchSeqRef.current ||
      sessionStore.getGeneration() !== generation ||
      companyIdRef.current !== requestedId;

    setLoading(true);
    setError(null);
    setRefreshError(null);
    setNotFound(false);
    setDenied(false);

    try {
      const response = await getAdminCompany(requestedId, {
        client,
        signal: controller.signal,
      });
      if (isStale()) {
        return;
      }
      companyRef.current = response.data;
      setCompany(response.data);
      setUnknownOutcome(false);
    } catch (err) {
      if (isStale()) {
        return;
      }
      if (isApiError(err)) {
        if (err.status === 403) {
          companyRef.current = null;
          setCompany(null);
          setDenied(true);
          setDialog(null);
          refreshProfileOnForbidden?.();
          return;
        }
        if (err.status === 404 || err.status === 400) {
          companyRef.current = null;
          setCompany(null);
          setNotFound(true);
          return;
        }
        if (isRateLimitedError(err)) {
          startFetchCooldown(err.retryAfterSeconds ?? DEFAULT_RATE_LIMIT_SECONDS);
        }
        if (companyRef.current === null) {
          setError(err);
        } else {
          setRefreshError(err);
        }
      } else {
        const networkError = new ApiError({
          status: 0,
          code: 'NETWORK_ERROR',
          serverMessage: 'Request failed.',
        });
        if (companyRef.current === null) {
          setError(networkError);
        } else {
          setRefreshError(networkError);
        }
      }
    } finally {
      if (seq === fetchSeqRef.current && !controller.signal.aborted && mountedRef.current) {
        setLoading(false);
      }
    }
  }, [
    canRead,
    companyId,
    companyIdValid,
    client,
    reloadKey,
    refreshProfileOnForbidden,
    isFetchBlocked,
    startFetchCooldown,
  ]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleReload = useCallback(() => {
    if (isFetchBlocked()) {
      return;
    }
    setReloadKey((current) => current + 1);
  }, [isFetchBlocked]);

  const openActionDialog = useCallback(
    (action: AdminModerationAction) => {
      if (!canModerate || actionsBlocked || loading || company === null) {
        return;
      }
      setSuccessMessage(null);
      setConflictNotice(false);
      setDialog({
        action,
        targetId: company.id,
        targetName: company.name,
        reason: '',
        reasonError: null,
        submitting: false,
        error: null,
      });
    },
    [actionsBlocked, canModerate, company, loading],
  );

  const handleDialogClose = useCallback(() => {
    if (dialog?.submitting === true || submittingRef.current) {
      return;
    }
    setDialog(null);
  }, [dialog]);

  const handleReasonChange = useCallback((value: string) => {
    setDialog((current) =>
      current === null
        ? current
        : { ...current, reason: value, reasonError: null },
    );
  }, []);

  const submitModeration = useCallback(async () => {
    if (dialog === null || company === null) {
      return;
    }
    if (submittingRef.current) {
      return;
    }
    if (actionsBlocked || loading || isMutationBlocked()) {
      return;
    }
    if (dialog.targetId !== company.id || companyIdRef.current !== dialog.targetId) {
      setDialog(null);
      return;
    }
    const action = dialog.action;
    const meta = getActionMeta(action, dict.admin);
    let reason: string | undefined;
    if (meta.requiresReason) {
      const trimmed = dialog.reason.trim();
      if (trimmed === '') {
        setDialog((current) =>
          current === null ? current : { ...current, reasonError: dict.admin.reasonRequired },
        );
        return;
      }
      if ([...trimmed].length > REASON_MAX_LENGTH) {
        setDialog((current) =>
          current === null ? current : { ...current, reasonError: dict.admin.reasonTooLong },
        );
        return;
      }
      reason = trimmed;
    }

    const allowed = MODERATION_ACTIONS_BY_STATUS[company.status] ?? [];
    if (!allowed.includes(action)) {
      setDialog(null);
      return;
    }

    const targetId = dialog.targetId;
    const requestedRouteId = companyId;
    const generation = sessionStore.getGeneration();
    const seq = mutationSeqRef.current + 1;
    mutationSeqRef.current = seq;
    submittingRef.current = true;
    setDialog((current) =>
      current === null
        ? current
        : { ...current, submitting: true, error: null, reasonError: null },
    );
    mutationAbortRef.current?.abort();
    const controller = new AbortController();
    mutationAbortRef.current = controller;
    const isStale = (): boolean =>
      controller.signal.aborted ||
      !mountedRef.current ||
      seq !== mutationSeqRef.current ||
      sessionStore.getGeneration() !== generation ||
      companyIdRef.current !== requestedRouteId;

    try {
      await moderateAdminCompany(targetId, action, {
        ...(reason === undefined ? {} : { reason }),
        client,
        signal: controller.signal,
      });
      if (isStale()) {
        return;
      }
      setDialog(null);
      setConflictNotice(false);
      setSuccessMessage(meta.success);
      setUnknownOutcome(false);
      // Refresh canonical detail; never trust the minimal mutation response
      // as the full display state.
      setReloadKey((current) => current + 1);
    } catch (err) {
      if (isStale()) {
        return;
      }
      if (isApiError(err)) {
        if (
          err.status === 0 ||
          err.code === 'NETWORK_ERROR' ||
          err.code === 'TIMEOUT'
        ) {
          // The request was sent but the response was lost. The outcome is
          // potentially unknown; require a canonical refresh before retrying.
          setDialog(null);
          setUnknownOutcome(true);
          return;
        }
        if (err.status === 401) {
          setDialog(null);
          return;
        }
        if (err.status === 403) {
          // Operation-level denial (ownership, active membership or a missing
          // moderation permission). Keep the dialog open with localized
          // feedback. Revoked capabilities are removed by the bounded
          // lifecycle profile refresh and by read-request 403 handling.
          setDialog((current) =>
            current === null ? current : { ...current, submitting: false, error: err },
          );
          return;
        }
        if (err.status === 404) {
          setDialog(null);
          companyRef.current = null;
          setCompany(null);
          setNotFound(true);
          return;
        }
        if (err.status === 409) {
          setDialog(null);
          setConflictNotice(true);
          setReloadKey((current) => current + 1);
          return;
        }
        if (isRateLimitedError(err)) {
          startMutationCooldown(err.retryAfterSeconds ?? DEFAULT_RATE_LIMIT_SECONDS);
          setDialog((current) =>
            current === null ? current : { ...current, submitting: false, error: err },
          );
          return;
        }
        if (err.status === 400 || err.status === 422) {
          const reasonError = reasonErrorFromApi(err, dict.admin);
          setDialog((current) =>
            current === null
              ? current
              : { ...current, submitting: false, error: err, reasonError },
          );
          return;
        }
        setDialog((current) =>
          current === null ? current : { ...current, submitting: false, error: err },
        );
        return;
      }
      // Network failure or timeout: the mutation may or may not have executed.
      // Do not retry automatically; require a canonical refresh first.
      setDialog(null);
      setUnknownOutcome(true);
    } finally {
      submittingRef.current = false;
      if (mutationAbortRef.current === controller) {
        mutationAbortRef.current = null;
      }
    }
  }, [
    dialog,
    company,
    companyId,
    client,
    dict.admin,
    actionsBlocked,
    loading,
    isMutationBlocked,
    startMutationCooldown,
  ]);

  const dialogMeta = useMemo(
    () => (dialog === null ? null : getActionMeta(dialog.action, dict.admin)),
    [dialog, dict.admin],
  );

  const validActions = useMemo(
    () => (company === null ? [] : MODERATION_ACTIONS_BY_STATUS[company.status] ?? []),
    [company],
  );

  const backLink = (
    <Link href="/admin/companies" className="admin-back-link">
      <AdminIcon name="arrowRight" size={16} />
      <span>{dict.admin.backToList}</span>
    </Link>
  );

  const breadcrumb = (
    <AdminBreadcrumbs
      pathname={`/admin/companies/${companyId}`}
      leafLabel={company?.name ?? null}
    />
  );

  if (!canRead || denied) {
    return (
      <div className="admin-page admin-detail-page">
        {breadcrumb}
        <div className="admin-panel">
          <EmptyState
            title={dict.admin.accessDeniedTitle}
            description={dict.admin.companiesDeniedDescription}
            action={backLink}
          />
        </div>
      </div>
    );
  }

  if (!companyIdValid || notFound) {
    return (
      <div className="admin-page admin-detail-page">
        {breadcrumb}
        <AdminPageHeader title={dict.admin.breadcrumbDealerDetail} />
        <div className="admin-panel">
          <EmptyState
            title={dict.admin.notFoundTitle}
            description={dict.admin.notFoundDescription}
            action={backLink}
          />
        </div>
      </div>
    );
  }

  if (error !== null && company === null) {
    const rateLimited = isRateLimitedError(error);
    const title = rateLimited ? dict.admin.rateLimitedTitle : dict.admin.detailErrorTitle;
    const description =
      rateLimited && fetchCooldownRemaining > 0
        ? dict.admin.rateLimitedDescription.replace(
            '{seconds}',
            String(fetchCooldownRemaining),
          )
        : getLocalizedApiErrorMessage(error, locale);
    return (
      <div className="admin-page admin-detail-page">
        {breadcrumb}
        <AdminPageHeader title={dict.admin.breadcrumbDealerDetail} />
        <div className="admin-panel">
          <ErrorState
            title={title}
            description={description}
            action={
              <button
                type="button"
                className="admin-btn admin-btn-primary"
                onClick={handleReload}
                disabled={rateLimited && fetchCooldownActive}
              >
                {dict.admin.retry}
              </button>
            }
          />
          <div>{backLink}</div>
        </div>
      </div>
    );
  }

  if (company === null) {
    return (
      <div className="admin-page admin-detail-page">
        <div className="admin-detail-topbar">
          {backLink}
          {breadcrumb}
        </div>
        <div
          className="admin-detail-skeleton admin-panel"
          aria-busy="true"
          aria-live="polite"
        >
          <span className="admin-sr-only">{dict.admin.loadingDetail}</span>
          <Skeleton height={28} width="42%" />
          <Skeleton height={18} width="65%" />
          <Skeleton height={120} />
        </div>
      </div>
    );
  }

  const status = company.status;
  const statusTone = companyStatusTone(status);
  const statusText = companyStatusLabel(status, dict.admin);
  const dialogRateLimited =
    dialog?.error != null && isRateLimitedError(dialog.error) ? dialog.error : null;
  const dialogErrorDescription =
    dialog?.error == null
      ? ''
      : dialogRateLimited !== null && mutationCooldownRemaining > 0
        ? dict.admin.rateLimitedDescription.replace('{seconds}', String(mutationCooldownRemaining))
        : getLocalizedApiErrorMessage(dialog.error, locale);
  const refreshRateLimited =
    refreshError !== null && isRateLimitedError(refreshError) ? refreshError : null;
  const refreshErrorDescription =
    refreshError === null
      ? ''
      : refreshRateLimited !== null && fetchCooldownRemaining > 0
        ? dict.admin.rateLimitedDescription.replace(
            '{seconds}',
            String(fetchCooldownRemaining),
          )
        : getLocalizedApiErrorMessage(refreshError, locale);

  return (
    <div className="admin-page admin-detail-page">
      <div className="admin-detail-topbar">
        {backLink}
        {breadcrumb}
      </div>

      <header className="admin-panel admin-detail-header">
        <SafeCompanyLogo
          src={company.logoUrl}
          label={dict.admin.logoAlt.replace('{name}', company.name)}
          initials={companyInitials(company.name)}
          size="lg"
        />
        <div className="admin-detail-heading">
          <p className="admin-detail-eyebrow">{dict.admin.fieldTypeDealer}</p>
          <div className="admin-detail-title-row">
            <h1 className="admin-page-title admin-detail-title">{company.name}</h1>
            <Badge
              tone={statusTone}
              className="admin-status-badge"
              data-status={status}
            >
              {statusText}
            </Badge>
          </div>
          {actionsBlocked && (
            <p className="admin-detail-stale" role="status">
              {dict.admin.statusStale}
            </p>
          )}
        </div>
      </header>

      {successMessage !== null && (
        <Alert tone="success" title={successMessage} />
      )}

      {conflictNotice && refreshError === null && (
        <Alert tone="warning" title={dict.admin.conflictTitle}>
          <p>{dict.admin.conflictDescription}</p>
        </Alert>
      )}

      {unknownOutcome && (
        <Alert tone="warning" title={dict.admin.unknownOutcomeTitle}>
          <p>{dict.admin.unknownOutcomeDescription}</p>
          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={handleReload}
            disabled={loading || fetchCooldownActive}
          >
            {dict.admin.refreshStatus}
          </button>
        </Alert>
      )}

      {refreshError !== null && (
        <Alert
          tone="danger"
          title={
            successMessage !== null
              ? dict.admin.refreshFailedTitle
              : conflictNotice
                ? dict.admin.conflictRefreshFailedTitle
                : dict.admin.detailErrorTitle
          }
        >
          <p>
            {successMessage !== null
              ? dict.admin.refreshFailedDescription
              : conflictNotice
                ? dict.admin.conflictRefreshFailedDescription
                : refreshErrorDescription}
          </p>
          {(successMessage !== null || conflictNotice) && (
            <p>{refreshErrorDescription}</p>
          )}
          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={handleReload}
            disabled={loading || fetchCooldownActive}
          >
            {dict.admin.retry}
          </button>
        </Alert>
      )}

      <section
        className="admin-panel admin-detail-info"
        aria-labelledby="admin-detail-general-title"
      >
        <div className="admin-panel-header">
          <h2 id="admin-detail-general-title" className="admin-panel-title">
            {dict.admin.sectionGeneral}
          </h2>
        </div>
        <dl className="admin-detail-fields">
          <DetailField label={dict.admin.fieldPhone}>
            {company.maskedPhone ?? '—'}
          </DetailField>
          <DetailField label={dict.admin.fieldStir}>
            {company.maskedStir ?? '—'}
          </DetailField>
          <DetailField label={dict.admin.fieldCreated}>
            {formatDateTime(company.createdAt, locale)}
          </DetailField>
          <DetailField label={dict.admin.fieldUpdated}>
            {formatDateTime(company.updatedAt, locale)}
          </DetailField>
        </dl>
        <p className="admin-detail-masked-note">{dict.admin.maskedNote}</p>
      </section>

      <section className="admin-panel admin-moderation-panel" aria-labelledby="admin-moderation-title">
        <div className="admin-panel-header">
          <h2
            id="admin-moderation-title"
            className="admin-panel-title"
            tabIndex={-1}
            ref={moderationHeadingRef}
          >
            {dict.admin.moderationTitle}
          </h2>
          <p className="admin-panel-description">{dict.admin.moderationDescription}</p>
        </div>

        {!canModerate ? (
          <p className="admin-moderation-readonly">{dict.admin.moderationReadOnly}</p>
        ) : stateUncertain ? (
          <Alert tone="warning" title={dict.admin.statusStale} />
        ) : validActions.length === 0 ? (
          <p className="admin-moderation-readonly">{dict.admin.moderationNoActions}</p>
        ) : (
          <div className="admin-moderation-actions">
            {validActions.map((action) => {
              const meta = getActionMeta(action, dict.admin);
              const destructive = meta.destructive;
              return (
                <button
                  key={action}
                  type="button"
                  className={
                    destructive
                      ? 'admin-btn admin-btn-danger'
                      : 'admin-btn admin-btn-primary'
                  }
                  onClick={() => openActionDialog(action)}
                  disabled={actionsBlocked || loading}
                  data-action={action}
                >
                  <AdminIcon name={meta.icon} size={17} />
                  {meta.label}
                </button>
              );
            })}
          </div>
        )}
      </section>

      <Dialog
        open={dialog !== null}
        onClose={handleDialogClose}
        title={dialogMeta?.label ?? ''}
        description={dialogMeta?.consequence}
        closeLabel={dict.admin.closeDialog}
        className="admin-moderation-dialog"
        initialFocusRef={dialogMeta?.requiresReason ? reasonInputRef : confirmButtonRef}
        footer={
          dialog !== null && dialogMeta !== null ? (
            <>
              <button
                type="button"
                className="admin-btn admin-btn-secondary"
                onClick={handleDialogClose}
                disabled={dialog.submitting}
              >
                {dict.admin.cancel}
              </button>
              <button
                type="button"
                ref={confirmButtonRef}
                className={
                  dialogMeta.destructive
                    ? 'admin-btn admin-btn-danger'
                    : 'admin-btn admin-btn-primary'
                }
                onClick={() => {
                  void submitModeration();
                }}
                disabled={
                  dialog.submitting ||
                  mutationCooldownActive ||
                  unknownOutcome
                }
              >
                {dialog.submitting ? dict.admin.submitting : dialogMeta.confirmLabel}
              </button>
            </>
          ) : undefined
        }
      >
        {dialog !== null && dialogMeta !== null && (
          <div className="admin-moderation-dialog">
            <div className="admin-dialog-target">
              <span className="admin-dialog-target-label">
                {dict.admin.dialogTargetLabel}
              </span>
              <span className="admin-dialog-target-name">{dialog.targetName}</span>
            </div>
            {dialogMeta.requiresReason && (
              <Field
                label={dict.admin.reasonLabel}
                hint={dict.admin.reasonHint}
                error={dialog.reasonError}
                required
              >
                <textarea
                  id="admin-moderation-reason"
                  ref={reasonInputRef}
                  className="ui-input admin-reason-input"
                  value={dialog.reason}
                  onChange={(event) => handleReasonChange(event.target.value)}
                  placeholder={dict.admin.reasonPlaceholder}
                  rows={4}
                  disabled={dialog.submitting}
                />
              </Field>
            )}
            {dialogMeta.requiresReason && (
              <p className="admin-reason-count" aria-live="polite">
                {dict.admin.reasonCount.replace('{count}', String([...dialog.reason].length))}
              </p>
            )}
            {mutationCooldownActive && (
              <p className="admin-cooldown-note" role="status">
                {dict.admin.rateLimitedDescription.replace(
                  '{seconds}',
                  String(mutationCooldownRemaining),
                )}
              </p>
            )}
            {dialog.error !== null && (
              <div className="admin-table-error">
                <ErrorState
                  title={
                    dialogRateLimited !== null
                      ? dict.admin.rateLimitedTitle
                      : dict.admin.operationErrorTitle
                  }
                  description={dialogErrorDescription}
                />
              </div>
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
}
