'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { AppHeader } from '../../components/app/AppHeader';
import {
  Alert,
  Badge,
  Button,
  Dialog,
  ErrorState,
  Field,
  Input,
  LoadingIndicator,
  Select,
  Skeleton,
} from '../../components/ui';
import type { ApiClient } from '../../lib/api/client';
import { getCompany, type Company } from '../../lib/api/companies';
import { getOffer, updateOffer, confirmOffer, archiveOffer, type OfferView } from '../../lib/api/dealer-offers';
import { getLocalizedApiErrorMessage } from '../../lib/api/error-messages';
import { isApiError, ApiError } from '../../lib/api/errors';
import { formatMoney } from '../../lib/format/money';
import { formatDateTime } from '../../lib/format/datetime';
import { fillTemplate } from '../../messages';
import { useLocale } from '../../providers/LocaleProvider';
import { useSession } from '../../providers/SessionProvider';
import { useRequireSession } from '../auth/useRequireSession';
import { sellingUnitLabel, availabilityLabel, availabilityTone, freshnessLabel, freshnessTone } from '../store-search/labels';

export interface DealerOfferDetailScreenProps {
  readonly companyId: string;
  readonly offerId: string;
  readonly client?: ApiClient | undefined;
}

const PRICE_PATTERN = /^\d+(\.\d{1,2})?$/;

function validatePrice(value: string): boolean {
  const trimmed = value.trim();
  if (!PRICE_PATTERN.test(trimmed)) return false;
  const integerPart = trimmed.split('.')[0] ?? '';
  if (integerPart.length === 0 || integerPart.length > 12) return false;
  if (/^0+(\.0+)?$/.test(trimmed)) return false;
  return true;
}

function validatePositiveInt(value: string): boolean {
  const trimmed = value.trim();
  return /^\d+$/.test(trimmed) && !/^0+$/.test(trimmed);
}

export function DealerOfferDetailScreen({ companyId, offerId, client }: DealerOfferDetailScreenProps) {
  const router = useRouter();
  const { locale, dict } = useLocale();
  const { session } = useSession();
  const authenticated = useRequireSession(`/dealer/${encodeURIComponent(companyId)}/offers/${encodeURIComponent(offerId)}`);

  const [company, setCompany] = useState<Company | null>(null);
  const [offer, setOffer] = useState<OfferView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  // Form state.
  const [price, setPrice] = useState('');
  const [sellingUnit, setSellingUnit] = useState<'piece' | 'box'>('piece');
  const [packQuantity, setPackQuantity] = useState('');
  const [minOrderQty, setMinOrderQty] = useState('');
  const [availabilityStatus, setAvailabilityStatus] = useState<'in_stock' | 'out_of_stock'>('in_stock');
  const [priceValidUntil, setPriceValidUntil] = useState('');

  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [mutationUncertain, setMutationUncertain] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);

  const hasSession = session.accessToken !== null;

  useEffect(() => {
    if (!hasSession) return;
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
    if (!hasSession) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void getOffer(companyId, offerId, { ...(client !== undefined ? { client } : {}), signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setOffer(result);
        setPrice(result.price);
        setSellingUnit(result.sellingUnit === 'box' ? 'box' : 'piece');
        setPackQuantity(result.packQuantity === null ? '' : String(result.packQuantity));
        setMinOrderQty(String(result.minOrderQty));
        setAvailabilityStatus(result.availabilityStatus === 'out_of_stock' ? 'out_of_stock' : 'in_stock');
        setPriceValidUntil(result.priceValidUntil ?? '');
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setError(isApiError(caught) ? getLocalizedApiErrorMessage(caught, locale) : dict.apiErrors.generic);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [client, companyId, offerId, hasSession, reloadToken, locale, dict.apiErrors.generic]);

  const canManage = company !== null && (company.status === 'pending' || company.status === 'verified');
  const companyPending = company?.status === 'pending';

  async function handleUpdate(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (saving || !canManage) return;
    setMutationError(null);
    setMutationUncertain(false);

    if (!validatePrice(price) || !validatePositiveInt(minOrderQty)) {
      setMutationError(dict.validation.formErrors);
      return;
    }
    if (sellingUnit === 'box' && !validatePositiveInt(packQuantity)) {
      setMutationError(dict.validation.formErrors);
      return;
    }
    if (sellingUnit === 'piece' && packQuantity.trim() !== '') {
      setMutationError(dict.validation.formErrors);
      return;
    }
    if (priceValidUntil.trim() !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(priceValidUntil.trim())) {
      setMutationError(dict.validation.formErrors);
      return;
    }

    setSaving(true);
    try {
      const updated = await updateOffer(
        companyId,
        offerId,
        {
          price: price.trim(),
          sellingUnit,
          packQuantity: sellingUnit === 'box' ? Number(packQuantity.trim()) : null,
          minOrderQty: Number(minOrderQty.trim()),
          availabilityStatus,
          priceValidUntil: priceValidUntil.trim() === '' ? null : priceValidUntil.trim(),
        },
        { ...(client !== undefined ? { client } : {}) },
      );
      setOffer(updated);
      setPrice(updated.price);
      setSellingUnit(updated.sellingUnit === 'box' ? 'box' : 'piece');
      setPackQuantity(updated.packQuantity === null ? '' : String(updated.packQuantity));
      setMinOrderQty(String(updated.minOrderQty));
      setAvailabilityStatus(updated.availabilityStatus === 'out_of_stock' ? 'out_of_stock' : 'in_stock');
      setPriceValidUntil(updated.priceValidUntil ?? '');
    } catch (caught) {
      if (isApiError(caught)) {
        if (caught.status === 0) {
          setMutationUncertain(true);
        }
        setMutationError(getLocalizedApiErrorMessage(caught, locale));
      } else {
        setMutationUncertain(true);
        setMutationError(dict.apiErrors.generic);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirm(): Promise<void> {
    if (confirming) return;
    setConfirming(true);
    setMutationError(null);
    setMutationUncertain(false);
    setConfirmOpen(false);
    try {
      const updated = await confirmOffer(companyId, offerId, { ...(client !== undefined ? { client } : {}) });
      setOffer(updated);
    } catch (caught) {
      if (isApiError(caught)) {
        if (caught.status === 0) setMutationUncertain(true);
        setMutationError(getLocalizedApiErrorMessage(caught, locale));
      } else {
        setMutationUncertain(true);
        setMutationError(dict.apiErrors.generic);
      }
    } finally {
      setConfirming(false);
    }
  }

  async function handleArchive(): Promise<void> {
    if (archiving) return;
    setArchiving(true);
    setMutationError(null);
    setMutationUncertain(false);
    setArchiveOpen(false);
    try {
      const updated = await archiveOffer(companyId, offerId, { ...(client !== undefined ? { client } : {}) });
      setOffer(updated);
    } catch (caught) {
      if (isApiError(caught)) {
        if (caught.status === 0) setMutationUncertain(true);
        setMutationError(getLocalizedApiErrorMessage(caught, locale));
      } else {
        setMutationUncertain(true);
        setMutationError(dict.apiErrors.generic);
      }
    } finally {
      setArchiving(false);
    }
  }

  async function handleAvailabilityChange(next: 'in_stock' | 'out_of_stock'): Promise<void> {
    if (saving) return;
    setSaving(true);
    setMutationError(null);
    setMutationUncertain(false);
    try {
      const updated = await updateOffer(
        companyId,
        offerId,
        { availabilityStatus: next },
        { ...(client !== undefined ? { client } : {}) },
      );
      setOffer(updated);
      setAvailabilityStatus(updated.availabilityStatus === 'out_of_stock' ? 'out_of_stock' : 'in_stock');
    } catch (caught) {
      if (isApiError(caught)) {
        if (caught.status === 0) setMutationUncertain(true);
        setMutationError(getLocalizedApiErrorMessage(caught, locale));
      } else {
        setMutationUncertain(true);
        setMutationError(dict.apiErrors.generic);
      }
    } finally {
      setSaving(false);
    }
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

  if (loading) {
    return (
      <div className="app-shell">
        <AppHeader client={client} showLogout />
        <main className="app-main">
          <div className="app-container">
            <LoadingIndicator label={dict.loading.default} />
            <Skeleton height={120} />
          </div>
        </main>
      </div>
    );
  }

  if (error !== null || offer === null) {
    return (
      <div className="app-shell">
        <AppHeader client={client} showLogout />
        <main className="app-main">
          <div className="app-container">
            <ErrorState
              title={dict.apiErrors.notFound}
              description={error ?? dict.apiErrors.generic}
              action={
                <Button variant="secondary" onClick={() => router.push(`/dealer/${encodeURIComponent(companyId)}/offers`)}>
                  {dict.dealer.listTitle}
                </Button>
              }
            />
          </div>
        </main>
      </div>
    );
  }

  const isArchived = offer.status === 'archived';

  return (
    <div className="app-shell">
      <AppHeader client={client} showLogout />
      <main className="app-main">
        <div className="app-container">
          <div className="search-page-head">
            <div>
              <h1 className="app-title">{dict.dealer.editTitle}</h1>
              <p className="app-description">{offer.productName}</p>
            </div>
            <div className="app-actions">
              <Button variant="secondary" size="sm" onClick={() => router.push(`/dealer/${encodeURIComponent(companyId)}/offers`)}>
                {dict.dealer.listTitle}
              </Button>
            </div>
          </div>

          {companyPending && (
            <div className="app-notice-list">
              <Alert tone="warning">{dict.companies.pendingDealerNotice}</Alert>
            </div>
          )}

          {!canManage && (
            <div className="app-notice-list">
              <Alert tone="danger">{dict.permissions.offerManageDenied}</Alert>
            </div>
          )}

          {mutationUncertain && (
            <div className="app-notice-list">
              <Alert tone="warning">{dict.contact.notConfirmed}</Alert>
            </div>
          )}

          {mutationError !== null && (
            <div className="app-notice-list">
              <Alert tone="danger">{mutationError}</Alert>
            </div>
          )}

          <section className="app-card" aria-label={dict.dealer.editTitle}>
            <dl className="workspace-facts">
              <dt>{dict.offers.normalizedPriceLabel}</dt>
              <dd>{formatMoney(offer.normalizedPrice, locale, { currency: offer.currency, trimTrailingZeros: true })}</dd>
              <dt>{dict.offers.lastConfirmedLabel}</dt>
              <dd>{formatDateTime(offer.lastConfirmedAt, locale)}</dd>
              <dt>{dict.offers.freshnessLabel}</dt>
              <dd>
                <Badge tone={freshnessTone(offer.freshness)}>{freshnessLabel(dict, offer.freshness)}</Badge>
              </dd>
            </dl>

            <form className="app-form" onSubmit={handleUpdate} noValidate style={{ marginTop: 16 }}>
              <Field label={dict.dealer.priceLabel} required>
                <Input value={price} disabled={!canManage || saving} onChange={(event) => setPrice(event.target.value)} />
              </Field>

              <Field label={dict.dealer.sellingUnitLabel} required>
                <Select
                  value={sellingUnit}
                  disabled={!canManage || saving}
                  onChange={(event) => {
                    const next = event.target.value === 'box' ? 'box' : 'piece';
                    setSellingUnit(next);
                    if (next === 'piece') setPackQuantity('');
                  }}
                >
                  <option value="piece">{dict.dealer.unitPiece}</option>
                  <option value="box">{dict.dealer.unitBox}</option>
                </Select>
              </Field>

              <Field label={dict.dealer.packQuantityLabel} required={sellingUnit === 'box'}>
                <Input
                  value={packQuantity}
                  disabled={!canManage || saving || sellingUnit === 'piece'}
                  onChange={(event) => setPackQuantity(event.target.value)}
                />
              </Field>

              <Field label={dict.dealer.minOrderLabel} required>
                <Input value={minOrderQty} disabled={!canManage || saving} onChange={(event) => setMinOrderQty(event.target.value)} />
              </Field>

              <Field label={dict.offers.availabilityLabel} required>
                <Select
                  value={availabilityStatus}
                  disabled={!canManage || saving}
                  onChange={(event) => setAvailabilityStatus(event.target.value === 'out_of_stock' ? 'out_of_stock' : 'in_stock')}
                >
                  <option value="in_stock">{dict.offers.inStock}</option>
                  <option value="out_of_stock">{dict.offers.outOfStock}</option>
                </Select>
              </Field>

              <Field label={dict.dealer.priceValidUntilLabel}>
                <Input type="date" value={priceValidUntil} disabled={!canManage || saving} onChange={(event) => setPriceValidUntil(event.target.value)} />
              </Field>

              <Alert tone="info">{dict.dealer.confirmNotice}</Alert>

              <div className="app-actions">
                <Button type="submit" loading={saving} loadingLabel={dict.loading.saving} disabled={!canManage || saving || isArchived}>
                  {dict.dealer.update}
                </Button>
              </div>
            </form>

            <div className="app-actions" style={{ marginTop: 16 }}>
              <Button
                variant="secondary"
                onClick={() => setConfirmOpen(true)}
                loading={confirming}
                loadingLabel={dict.loading.submitting}
                disabled={!canManage || confirming || isArchived}
              >
                {dict.dealer.confirm}
              </Button>
              <Select
                value={availabilityStatus}
                disabled={!canManage || saving}
                onChange={(event) => void handleAvailabilityChange(event.target.value === 'out_of_stock' ? 'out_of_stock' : 'in_stock')}
              >
                <option value="in_stock">{dict.offers.inStock}</option>
                <option value="out_of_stock">{dict.offers.outOfStock}</option>
              </Select>
              <Button
                variant="danger"
                onClick={() => setArchiveOpen(true)}
                loading={archiving}
                loadingLabel={dict.loading.submitting}
                disabled={archiving || isArchived}
              >
                {dict.dealer.archive}
              </Button>
            </div>
          </section>

          <Dialog
            open={confirmOpen}
            onClose={() => setConfirmOpen(false)}
            title={dict.dealer.confirm}
            description={dict.dealer.confirmNotice}
            closeLabel={dict.common.toastClose}
            footer={
              <>
                <Button variant="secondary" onClick={() => setConfirmOpen(false)} disabled={confirming}>
                  {dict.contact.cancel}
                </Button>
                <Button onClick={() => void handleConfirm()} loading={confirming} disabled={confirming}>
                  {dict.dealer.confirm}
                </Button>
              </>
            }
          />

          <Dialog
            open={archiveOpen}
            onClose={() => setArchiveOpen(false)}
            title={dict.dealer.archive}
            description={dict.dealer.archiveNotice}
            closeLabel={dict.common.toastClose}
            footer={
              <>
                <Button variant="secondary" onClick={() => setArchiveOpen(false)} disabled={archiving}>
                  {dict.contact.cancel}
                </Button>
                <Button variant="danger" onClick={() => void handleArchive()} loading={archiving} disabled={archiving}>
                  {dict.dealer.archive}
                </Button>
              </>
            }
          />
        </div>
      </main>
    </div>
  );
}