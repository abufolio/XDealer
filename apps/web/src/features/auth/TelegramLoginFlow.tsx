'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { AppHeader } from '../../components/app/AppHeader';
import { Alert, Button, Field, Input, LoadingIndicator } from '../../components/ui';
import {
  completeTelegramChallenge,
  createTelegramChallenge,
  getTelegramChallengeStatus,
} from '../../lib/api/auth';
import type { ApiClient, ApiMethodOptions } from '../../lib/api/client';
import { getLocalizedApiErrorMessage } from '../../lib/api/error-messages';
import { isApiError } from '../../lib/api/errors';
import {
  formatUzbekPhoneInput,
  normalizeUzbekPhone,
} from '../../lib/auth/phone';
import { validateReturnPath } from '../../lib/auth/return-path';
import { fillTemplate } from '../../messages';
import { useLocale } from '../../providers/LocaleProvider';
import { useSession } from '../../providers/SessionProvider';

type Step = 'phone' | 'waiting' | 'fullName';

interface TelegramLoginFlowProps {
  readonly client?: ApiClient | undefined;
  readonly initialReturnTo?: string | null | undefined;
  readonly onBack?: (() => void) | undefined;
}

const MAX_NETWORK_RETRIES = 3;
const POLL_INTERVAL_MS = 2000;
const NETWORK_RETRY_BASE_MS = 1000;

function isSafeBotDeepLink(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 't.me';
  } catch {
    return false;
  }
}

export function TelegramLoginFlow({ client, initialReturnTo, onBack }: TelegramLoginFlowProps) {
  const router = useRouter();
  const { locale, dict } = useLocale();
  const { establishSession } = useSession();
  const t = dict.telegramAuth;

  const [step, setStep] = useState<Step>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [botDeepLink, setBotDeepLink] = useState<string | null>(null);
  const [expiresIn, setExpiresIn] = useState<number | null>(null);
  const [challengeDeadline, setChallengeDeadline] = useState<number | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());
  const [pending, setPending] = useState<'create' | 'complete' | null>(null);
  const [fullName, setFullName] = useState('');
  const [fullNameError, setFullNameError] = useState<string | null>(null);

  const pendingRef = useRef(false);
  const cancelledRef = useRef(false);
  const completedRef = useRef(false);
  const activeChallengeRef = useRef<string | null>(null);
  const callOptions: ApiMethodOptions | undefined = client !== undefined ? { client } : undefined;
  const targetPath = validateReturnPath(initialReturnTo) ?? '/select-company';

  useEffect(() => {
    if (cooldownUntil === null) return;
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= cooldownUntil) setCooldownUntil(null);
    }, 500);
    return () => window.clearInterval(interval);
  }, [cooldownUntil]);

  useEffect(() => {
    if (challengeDeadline === null) return;
    const interval = window.setInterval(() => {
      setNow(Date.now());
    }, 500);
    return () => window.clearInterval(interval);
  }, [challengeDeadline]);

  const cooldownRemaining =
    cooldownUntil !== null && cooldownUntil > now
      ? Math.max(1, Math.ceil((cooldownUntil - now) / 1000))
      : 0;

  const challengeExpired =
    challengeDeadline !== null && challengeDeadline <= now;

  function reset(): void {
    activeChallengeRef.current = null;
    setChallengeId(null);
    setBotDeepLink(null);
    setExpiresIn(null);
    setChallengeDeadline(null);
    setFullName('');
    setFullNameError(null);
    setFormError(null);
    setStep('phone');
  }

  async function handleCreate(event?: FormEvent): Promise<void> {
    event?.preventDefault();
    if (pendingRef.current) return;
    const normalized = normalizeUzbekPhone(phoneInput);
    if (normalized === null) {
      setPhoneError(dict.validation.invalidPhone);
      return;
    }
    if (cooldownRemaining > 0) return;
    pendingRef.current = true;
    setPending('create');
    setPhoneError(null);
    setFormError(null);
    try {
      const result = await createTelegramChallenge({ phone: normalized }, callOptions);
      activeChallengeRef.current = result.challengeId;
      setChallengeId(result.challengeId);
      setBotDeepLink(isSafeBotDeepLink(result.botDeepLink) ? result.botDeepLink : null);
      setExpiresIn(result.expiresIn);
      setChallengeDeadline(Date.now() + result.expiresIn * 1000);
      completedRef.current = false;
      setStep('waiting');
    } catch (error) {
      if (isApiError(error) && error.status === 429 && error.retryAfterSeconds !== null && error.retryAfterSeconds > 0) {
        const current = Date.now();
        setNow(current);
        setCooldownUntil(current + error.retryAfterSeconds * 1000);
      }
      setFormError(isApiError(error) ? getLocalizedApiErrorMessage(error, locale) : dict.apiErrors.generic);
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  }

  async function completeChallenge(fullNameValue?: string): Promise<void> {
    if (challengeId === null || completedRef.current) return;
    const currentChallenge = challengeId;
    pendingRef.current = true;
    setPending('complete');
    setFormError(null);
    try {
      const tokens = await completeTelegramChallenge(
        { challengeId: currentChallenge, ...(fullNameValue === undefined ? {} : { fullName: fullNameValue }) },
        callOptions,
      );
      if (activeChallengeRef.current !== currentChallenge) return;
      completedRef.current = true;
      reset();
      establishSession({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresIn: tokens.expiresIn,
      });
      router.replace(targetPath);
    } catch (error) {
      if (activeChallengeRef.current !== currentChallenge) return;
      if (fullNameValue === undefined && isApiError(error) && error.status === 400 && error.code === 'VALIDATION_ERROR' && error.details.every((d) => d.field === 'fullName')) {
        setStep('fullName');
        setFullNameError(null);
        return;
      }
      if (fullNameValue !== undefined && isApiError(error) && error.status === 400) {
        setFormError(getLocalizedApiErrorMessage(error, locale));
        return;
      }
      if (isApiError(error) && error.code === 'AUTH_TELEGRAM_CONFLICT') {
        reset();
        setFormError(t.conflict);
        setStep('phone');
        return;
      }
      if (isApiError(error) && error.code === 'AUTH_CHALLENGE_EXPIRED') {
        setFormError(t.expired);
        return;
      }
      setFormError(isApiError(error) ? getLocalizedApiErrorMessage(error, locale) : dict.apiErrors.generic);
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  }

  useEffect(() => {
    if (step !== 'waiting' || challengeId === null) return;
    cancelledRef.current = false;
    const controller = new AbortController();
    let active = true;
    const thisChallenge = challengeId;
    activeChallengeRef.current = thisChallenge;

    async function poll(): Promise<void> {
      let networkRetries = 0;
      while (active && !cancelledRef.current && activeChallengeRef.current === thisChallenge) {
        if (challengeDeadline !== null && Date.now() >= challengeDeadline) {
          if (active && !cancelledRef.current && activeChallengeRef.current === thisChallenge) {
            setFormError(t.expired);
          }
          return;
        }
        try {
          const result = await getTelegramChallengeStatus(thisChallenge, {
            client,
            signal: controller.signal,
          });
          if (!active || cancelledRef.current || activeChallengeRef.current !== thisChallenge) return;
          networkRetries = 0;
          setExpiresIn(result.expiresIn);
          if (result.expiresIn > 0) {
            setChallengeDeadline(Date.now() + result.expiresIn * 1000);
          }
          if (result.status === 'verified') {
            if (!completedRef.current) {
              await completeChallenge();
            }
            return;
          }
          if (result.status === 'expired') {
            setFormError(t.expired);
            return;
          }
          if (result.status === 'failed' || result.status === 'consumed') {
            setFormError(t.conflict);
            return;
          }
        } catch (error) {
          if (controller.signal.aborted) return;
          if (activeChallengeRef.current !== thisChallenge) return;
          if (isApiError(error) && error.code === 'AUTH_CHALLENGE_EXPIRED') {
            setFormError(t.expired);
            return;
          }
          if (isApiError(error) && error.code === 'AUTH_TELEGRAM_CONFLICT') {
            setFormError(t.conflict);
            return;
          }
          if (isApiError(error) && (error.status === 0 || error.code === 'NETWORK_ERROR')) {
            networkRetries += 1;
            if (networkRetries > MAX_NETWORK_RETRIES) {
              setFormError(getLocalizedApiErrorMessage(error, locale));
              return;
            }
            const delay = NETWORK_RETRY_BASE_MS * Math.pow(2, networkRetries - 1);
            await new Promise((resolve) => window.setTimeout(resolve, delay));
            continue;
          }
          setFormError(isApiError(error) ? getLocalizedApiErrorMessage(error, locale) : dict.apiErrors.generic);
          return;
        }
        await new Promise((resolve) => window.setTimeout(resolve, POLL_INTERVAL_MS));
      }
    }

    void poll();
    return () => {
      active = false;
      cancelledRef.current = true;
      controller.abort();
    };
  }, [step, challengeId, challengeDeadline, client, locale, dict, t]);

  function handleCancel(): void {
    cancelledRef.current = true;
    reset();
  }

  const busy = pending !== null;

  return (
    <div className="app-shell">
      <AppHeader client={client} />
      <main className="app-main">
        <div className="app-container app-narrow">
          <section className="app-card" aria-labelledby="telegram-login-title">
            <h1 id="telegram-login-title" className="app-title">{t.title}</h1>
            <p className="app-description">{t.description}</p>

            {formError !== null && (
              <div className="app-notice-list">
                <Alert tone="danger">{formError}</Alert>
              </div>
            )}

            {step === 'phone' && (
              <form className="app-form" onSubmit={(e) => void handleCreate(e)} noValidate>
                <Field label={dict.auth.phoneLabel} hint={dict.auth.phoneHint} error={phoneError} required>
                  <Input
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={phoneInput}
                    placeholder={dict.auth.phonePlaceholder}
                    disabled={busy}
                    onChange={(e) => {
                      setPhoneInput(formatUzbekPhoneInput(e.target.value));
                      if (phoneError !== null) setPhoneError(null);
                    }}
                  />
                </Field>
                <div className="app-stack">
                  <Button type="submit" fullWidth loading={pending === 'create'} loadingLabel={dict.auth.requestingCode} disabled={busy || cooldownRemaining > 0}>
                    {pending === 'create' ? dict.auth.requestingCode : dict.auth.requestCode}
                  </Button>
                  {onBack !== undefined && (
                    <Button variant="ghost" onClick={onBack} disabled={busy}>{dict.auth.changePhone}</Button>
                  )}
                  {cooldownRemaining > 0 && (
                    <p className="app-hint" role="status">{fillTemplate(dict.auth.resendCooldown, { seconds: cooldownRemaining })}</p>
                  )}
                </div>
              </form>
            )}

            {step === 'waiting' && (
              <div className="app-form">
                <Alert tone="info">{t.waiting}</Alert>
                {expiresIn !== null && (
                  <p className="app-hint" role="status">{fillTemplate(dict.auth.codeExpiresIn, { seconds: challengeExpired ? 0 : expiresIn })}</p>
                )}
                <p className="app-hint">{t.waitingHint}</p>
                {botDeepLink !== null && (
                  <Button fullWidth onClick={() => window.open(botDeepLink, '_blank', 'noopener,noreferrer')}>
                    {t.openTelegram}
                  </Button>
                )}
                {pending === 'complete' && <LoadingIndicator inline label={dict.auth.completingRegistration} />}
                <div className="app-actions">
                  <Button variant="ghost" onClick={handleCancel} disabled={busy}>{t.cancel}</Button>
                  <Button variant="secondary" onClick={() => void handleCreate()} disabled={busy || cooldownRemaining > 0}>{t.retry}</Button>
                </div>
              </div>
            )}

            {step === 'fullName' && (
              <form className="app-form" onSubmit={(e) => {
                e.preventDefault();
                const trimmed = fullName.trim();
                if (trimmed.length === 0) {
                  setFullNameError(dict.auth.fullNameRequired);
                  return;
                }
                if (trimmed.length > 150) {
                  setFullNameError(dict.auth.fullNameTooLong);
                  return;
                }
                setFullNameError(null);
                void completeChallenge(trimmed);
              }} noValidate>
                <Alert tone="info" title={dict.auth.newAccountTitle}>{dict.auth.newAccountDescription}</Alert>
                <Field label={dict.auth.fullNameLabel} error={fullNameError} required>
                  <Input
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    placeholder={dict.auth.fullNamePlaceholder}
                    disabled={busy}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (fullNameError !== null) setFullNameError(null);
                    }}
                  />
                </Field>
                <div className="app-stack">
                  <Button type="submit" fullWidth loading={pending === 'complete'} loadingLabel={dict.auth.completingRegistration} disabled={busy}>
                    {pending === 'complete' ? dict.auth.completingRegistration : dict.auth.completeRegistration}
                  </Button>
                  <Button variant="ghost" onClick={handleCancel} disabled={busy}>{t.cancel}</Button>
                </div>
              </form>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}