'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { useRouter } from 'next/navigation';

import { Alert, Badge, Button, Dialog, ErrorState } from '../../components/ui';
import type { ApiClient } from '../../lib/api/client';
import { isApiError, ApiError } from '../../lib/api/errors';
import { initiateContact, type ContactInitiationView } from '../../lib/api/contact';
import type { StoreOfferComparisonView } from '../../lib/api/store-search';
import { getLocalizedApiErrorMessage } from '../../lib/api/error-messages';
import { safePhoneHref, safeTelegramUrl } from '../../lib/contact-links';
import { formatDateOnly, formatDateTime } from '../../lib/format/datetime';
import { formatMoney } from '../../lib/format/money';
import { fillTemplate } from '../../messages';
import { useLocale } from '../../providers/LocaleProvider';
import { useSession } from '../../providers/SessionProvider';
import { ComparisonBasisLabel } from './ComparisonBasisLabel';
import {
  availabilityLabel,
  availabilityTone,
  freshnessLabel,
  freshnessTone,
  isOutOfStock,
  sellingUnitLabel,
} from './labels';

export interface OfferComparisonCardProps {
  readonly offer: StoreOfferComparisonView;
  readonly companyId?: string | undefined;
  readonly productId?: string | undefined;
  readonly productName?: string | undefined;
  readonly client?: ApiClient | undefined;
  readonly onRefreshOffers?: (() => void) | undefined;
}

type ContactChannel = 'phone' | 'telegram';

export function OfferComparisonCard({
  offer,
  companyId,
  productId,
  productName,
  client,
  onRefreshOffers,
}: OfferComparisonCardProps) {
  const { locale, dict } = useLocale();
  const { session } = useSession();
  const router = useRouter();
  const outOfStock = isOutOfStock(offer.availabilityStatus);
  const isBox = offer.price.sellingUnit === 'box';
  const originalPrice = formatMoney(offer.price.amount, locale, {
    currency: offer.price.currency,
  });
  const normalizedPrice = formatMoney(offer.normalizedPrice.amount, locale, {
    currency: offer.normalizedPrice.currency,
    trimTrailingZeros: true,
  });
  const logoUrl =
    offer.dealer.logoUrl !== null && offer.dealer.logoUrl.trim() !== ''
      ? offer.dealer.logoUrl
      : null;

  const [selectedChannel, setSelectedChannel] = useState<ContactChannel | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<ContactInitiationView | null>(null);
  const [contactError, setContactError] = useState<ApiError | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [offerUnavailable, setOfferUnavailable] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const requestIdRef = useRef(0);
  const contextReady = Boolean(companyId && productId);

  // Invalidate stale contact results when the offer context changes.
  useEffect(() => {
    requestIdRef.current += 1;
    setPending(false);
    setDialogOpen(false);
    setSelectedChannel(null);
    setResult(null);
    setContactError(null);
    setOfferUnavailable(false);
    setUncertain(false);
    setCooldownUntil(null);
  }, [companyId, productId, offer.id]);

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

  const hasPhone = offer.contactChannels.phone === true;
  const hasTelegram = offer.contactChannels.telegram === true;

  const openDialog = useCallback((channel: ContactChannel) => {
    if (!contextReady || pending || cooldownRemaining > 0 || offerUnavailable) {
      return;
    }
    setSelectedChannel(channel);
    setContactError(null);
    setUncertain(false);
    setDialogOpen(true);
  }, [contextReady, pending, cooldownRemaining, offerUnavailable]);

  const closeDialog = useCallback(() => {
    if (pending) {
      return;
    }
    setDialogOpen(false);
    setSelectedChannel(null);
  }, [pending]);

  const dismissResult = useCallback(() => {
    setResult(null);
  }, []);

  const submitContact = useCallback(async () => {
    if (selectedChannel === null || pending || cooldownRemaining > 0 || offerUnavailable || !companyId || !productId) {
      return;
    }
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setPending(true);
    setContactError(null);
    setUncertain(false);

    try {
      const response = await initiateContact(
        companyId,
        offer.id,
        { channel: selectedChannel },
        client !== undefined ? { client } : {},
      );
      if (requestIdRef.current !== requestId) {
        return;
      }
      setResult(response);
      setDialogOpen(false);
      setSelectedChannel(null);
    } catch (caught: unknown) {
      if (requestIdRef.current !== requestId) {
        return;
      }
      // Surface the error on the card and require a fresh confirmation before retrying.
      setDialogOpen(false);
      setSelectedChannel(null);
      if (isApiError(caught)) {
        setContactError(caught);
        if (caught.status === 404) {
          setOfferUnavailable(true);
          onRefreshOffers?.();
        } else if (caught.status === 422) {
          onRefreshOffers?.();
        } else if (
          caught.status === 429 &&
          caught.retryAfterSeconds !== null &&
          caught.retryAfterSeconds > 0
        ) {
          const current = Date.now();
          setNow(current);
          setCooldownUntil(current + caught.retryAfterSeconds * 1000);
        } else if (caught.status === 401) {
          if (session.accessToken === null) {
            router.push(
              `/login?returnTo=${encodeURIComponent(
                `/store/${encodeURIComponent(companyId)}/products/${encodeURIComponent(productId)}`,
              )}`,
            );
          }
        }
        if (caught.code === 'NETWORK_ERROR') {
          setUncertain(true);
        }
      } else {
        setContactError(
          new ApiError({
            status: 0,
            code: 'NETWORK_ERROR',
            serverMessage: 'Network request failed.',
          }),
        );
        setUncertain(true);
      }
    } finally {
      if (requestIdRef.current === requestId) {
        setPending(false);
      }
    }
  }, [
    client,
    companyId,
    cooldownRemaining,
    offerUnavailable,
    offer.id,
    onRefreshOffers,
    pending,
    productId,
    router,
    selectedChannel,
    session.accessToken,
  ]);

  const channelLabel =
    selectedChannel === 'phone'
      ? dict.contact.phone
      : selectedChannel === 'telegram'
        ? dict.contact.telegram
        : '';

  const confirmDescription =
    selectedChannel !== null
      ? fillTemplate(dict.contact.confirmDescription, {
          dealer: offer.dealer.name,
          channel: channelLabel,
        })
      : dict.contact.destinationReveal;

  const resultMatches = result !== null && result.offerId === offer.id;
  const resultPhoneHref =
    resultMatches && result.channel === 'phone'
      ? safePhoneHref(result.destination)
      : null;
  const resultTelegramHref =
    resultMatches && result.channel === 'telegram'
      ? safeTelegramUrl(result.destination)
      : null;

  const dialogTitle = dict.contact.confirmTitle;

  return (
    <article
      className={
        outOfStock ? 'offer-comparison-card is-out-of-stock' : 'offer-comparison-card'
      }
    >
      <div className="offer-card-head">
        <div className="offer-dealer">
          {logoUrl !== null && (
            <img className="offer-dealer-logo" src={logoUrl} alt="" loading="lazy" />
          )}
          <div>
            <p className="offer-price-label">{dict.storeSearch.dealerLabel}</p>
            <h3 className="offer-comparison-dealer-name">{offer.dealer.name}</h3>
          </div>
        </div>
        <div className="company-badges">
          <Badge tone={availabilityTone(offer.availabilityStatus)}>
            {availabilityLabel(dict, offer.availabilityStatus)}
          </Badge>
          <Badge tone={freshnessTone(offer.freshness)}>
            {freshnessLabel(dict, offer.freshness)}
          </Badge>
        </div>
      </div>

      <div className="offer-price-grid">
        <div className="offer-price-box">
          <p className="offer-price-label">{dict.offers.priceLabel}</p>
          <p className="offer-price-value">{originalPrice}</p>
          <p className="app-hint">
            {sellingUnitLabel(dict, offer.price.sellingUnit)}
            {isBox && (
              <>
                {' · '}
                {dict.offers.packQuantityLabel}:{' '}
                {offer.price.packQuantity === null ? '—' : offer.price.packQuantity}
              </>
            )}
          </p>
        </div>
        <div className="offer-price-box">
          <p className="offer-price-label">{dict.offers.normalizedPriceLabel}</p>
          <p className="offer-price-value">{normalizedPrice}</p>
          <p className="app-hint">
            <ComparisonBasisLabel basis={offer.normalizedPrice.basis} />
          </p>
        </div>
      </div>

      <dl className="offer-facts">
        <div>
          <dt>{dict.offers.minOrderLabel}</dt>
          <dd>{offer.minOrderQty}</dd>
        </div>
        <div>
          <dt>{dict.offers.availabilityLabel}</dt>
          <dd>{availabilityLabel(dict, offer.availabilityStatus)}</dd>
        </div>
        <div>
          <dt>{dict.offers.freshnessLabel}</dt>
          <dd>{freshnessLabel(dict, offer.freshness)}</dd>
        </div>
        <div>
          <dt>{dict.offers.lastConfirmedLabel}</dt>
          <dd>{formatDateTime(offer.lastConfirmedAt, locale)}</dd>
        </div>
        <div>
          <dt>{dict.offers.priceValidUntilLabel}</dt>
          <dd>
            {offer.priceValidUntil === null
              ? dict.storeSearch.notSpecified
              : formatDateOnly(offer.priceValidUntil, locale)}
          </dd>
        </div>
      </dl>

      <div className="offer-channels">
        <Badge tone={offer.contactChannels.phone ? 'success' : 'neutral'}>
          {offer.contactChannels.phone
            ? dict.offers.contactPhoneAvailable
            : dict.offers.contactPhoneUnavailable}
        </Badge>
        <Badge tone={offer.contactChannels.telegram ? 'success' : 'neutral'}>
          {offer.contactChannels.telegram
            ? dict.offers.contactTelegramAvailable
            : dict.offers.contactTelegramUnavailable}
        </Badge>
      </div>

      <div className="offer-contact-actions">
        {offerUnavailable ? (
          <Alert tone="warning">{dict.contact.offerUnavailable}</Alert>
        ) : !hasPhone && !hasTelegram ? (
          <p className="app-hint">{dict.contact.noChannels}</p>
        ) : (
          <>
            {hasPhone && (
              <Button
                variant="secondary"
                size="sm"
                disabled={!contextReady || pending || cooldownRemaining > 0}
                onClick={() => openDialog('phone')}
              >
                {dict.contact.phone}
              </Button>
            )}
            {hasTelegram && (
              <Button
                variant="secondary"
                size="sm"
                disabled={!contextReady || pending || cooldownRemaining > 0}
                onClick={() => openDialog('telegram')}
              >
                {dict.contact.telegram}
              </Button>
            )}
          </>
        )}
      </div>

      {contactError !== null && (
        <div className="app-notice-list" style={{ marginTop: 12 }}>
          <ErrorState
            title={dict.contact.title}
            description={
              contactError.status === 404
                ? dict.contact.offerUnavailable
                : contactError.status === 422
                  ? dict.contact.channelUnavailable
                  : contactError.status === 403
                    ? dict.contact.accessDenied
                    : contactError.code === 'NETWORK_ERROR'
                      ? dict.contact.notConfirmed
                      : getLocalizedApiErrorMessage(contactError, locale)
            }
          />
        </div>
      )}

      {uncertain && (
        <Alert tone="warning">{dict.contact.uncertain}</Alert>
      )}

      {cooldownRemaining > 0 && (
        <p className="app-hint" role="status" style={{ marginTop: 8 }}>
          {fillTemplate(dict.contact.rateLimitedCountdown, {
            seconds: cooldownRemaining,
          })}
        </p>
      )}

      {resultMatches && result !== null && (
        <div className="contact-result" role="status">
          <Alert tone="success" title={dict.contact.successTitle}>
            <p>{dict.storeSearch.dealerLabel}: {offer.dealer.name}</p>
            <p>{dict.storeSearch.offersTitle}: {productName ?? offer.id}</p>
            <p>
              {dict.contact.channelLabel}:{' '}
              {result.channel === 'phone' ? dict.contact.phone : dict.contact.telegram}
            </p>
            <p className="offer-price-label">{dict.contact.destinationLabel}</p>
            <p>{result.destination}</p>
            <p>
              {dict.contact.eventTimeLabel}:{' '}
              {formatDateTime(result.occurredAt, locale)}
            </p>
            <div className="app-actions" style={{ marginTop: 8 }}>
              {result.channel === 'phone' && resultPhoneHref !== null && (
                <a
                  className="btn btn-primary btn-sm"
                  href={resultPhoneHref}
                  onClick={(event) => event.stopPropagation()}
                >
                  {dict.contact.callAction}
                </a>
              )}
              {result.channel === 'phone' && resultPhoneHref === null && (
                <p className="app-hint">{dict.contact.invalidDestination}</p>
              )}
              {result.channel === 'telegram' && resultTelegramHref !== null && (
                <a
                  className="btn btn-primary btn-sm"
                  href={resultTelegramHref}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {dict.contact.openTelegramAction}
                </a>
              )}
              {result.channel === 'telegram' && resultTelegramHref === null && (
                <p className="app-hint">{dict.contact.invalidDestination}</p>
              )}
              <Button variant="ghost" size="sm" onClick={dismissResult}>
                {dict.contact.dismiss}
              </Button>
            </div>
          </Alert>
        </div>
      )}

      <Dialog
        open={dialogOpen}
        onClose={closeDialog}
        title={dialogTitle}
        description={confirmDescription}
        closeLabel={dict.contact.cancel}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={closeDialog} disabled={pending}>
              {dict.contact.cancel}
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={pending}
              loadingLabel={dict.contact.initiating}
              onClick={submitContact}
              disabled={pending}
            >
              {dict.contact.confirmContact}
            </Button>
          </>
        }
      >
        <p>{dict.contact.destinationReveal}</p>
      </Dialog>
    </article>
  );
}

// Re-export safe helpers for callers that import from this module.
export { safePhoneHref, safeTelegramUrl } from '../../lib/contact-links';